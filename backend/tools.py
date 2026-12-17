import ipaddress
from datetime import datetime, timezone
import json
import json
import hashlib
import os
import platform
import psutil
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from pypdf import PdfReader
from docx import Document
from openpyxl import Workbook, load_workbook
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from xml.sax.saxutils import escape
from urllib.parse import urlparse

import requests
from send2trash import send2trash
from fastapi import HTTPException

# Mant?m processos auxiliares sem janelas de console.
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)

# Reutiliza a pasta persistente de dados da NOVA-AI para os backups.
from backend.permissions import (
    DATA_DIR,
    WORKSPACE,
    authorized_path,
    authorized_roots,
)

MAX_READ_SIZE = 1_000_000
MAX_DOWNLOAD_SIZE = 25 * 1024 * 1024

TEXT_EXTENSIONS = {
    ".txt", ".md", ".json", ".csv", ".xml", ".html", ".css",
    ".js", ".jsx", ".ts", ".tsx", ".py", ".java", ".c", ".cpp",
    ".h", ".sql", ".yaml", ".yml", ".toml", ".ini", ".log",
    ".env.example", ".bat", ".ps1"
}


def list_files(path="."):
    folder = authorized_path(path)

    if not folder.exists() or not folder.is_dir():
        raise HTTPException(404, "Pasta não encontrada.")

    items = []

    try:
        entries = sorted(folder.iterdir(), key=lambda item: item.name.lower())

        for item in entries:
            try:
                if item.is_symlink():
                    continue

                items.append({
                    "name": item.name,
                    "type": "folder" if item.is_dir() else "file",
                    "size": item.stat().st_size if item.is_file() else None,
                })
            except OSError:
                continue

    except PermissionError:
        raise HTTPException(403, "Sem permissão para listar essa pasta.")

    return {"path": str(folder), "items": items}


def analyze_system_cleanup():
    # Analisa arquivos temporários sem excluir ou modificar nada.
    candidates = [
        ("Temporários do usuário", os.environ.get("TEMP")),
        ("Temporários do Windows", str(Path(os.environ.get("WINDIR", r"C:\Windows")) / "Temp")),
    ]

    locations = []
    total_files = 0
    total_bytes = 0
    inaccessible = 0

    for label, raw_path in candidates:
        if not raw_path:
            continue

        root = Path(raw_path)

        try:
            if root.is_symlink() or not root.is_dir():
                continue
            root = root.resolve(strict=True)
        except (OSError, RuntimeError, ValueError):
            inaccessible += 1
            continue

        pending = [root]
        files = 0
        size_bytes = 0

        while pending:
            current = pending.pop()
            try:
                with os.scandir(current) as entries:
                    for entry in entries:
                        try:
                            info = entry.stat(follow_symlinks=False)

                            # Ignora links e pontos de reanálise.
                            if getattr(info, "st_file_attributes", 0) & 0x400:
                                continue

                            if entry.is_dir(follow_symlinks=False):
                                pending.append(Path(entry.path))
                            elif entry.is_file(follow_symlinks=False):
                                files += 1
                                size_bytes += info.st_size
                        except OSError:
                            inaccessible += 1
            except OSError:
                inaccessible += 1

        total_files += files
        total_bytes += size_bytes
        locations.append({
            "location": label,
            "path": str(root),
            "files": files,
            "size_bytes": size_bytes,
        })

    # Retorna somente o relatório da análise.
    return {
        "success": True,
        "analysis_only": True,
        "total_files": total_files,
        "total_size_bytes": total_bytes,
        "total_size_mb": round(total_bytes / (1024 * 1024), 2),
        "inaccessible": inaccessible,
        "locations": locations,
    }

def get_system_cleanup_candidates(max_files=100):
    # Valida a quantidade solicitada e mantém um limite máximo de segurança.
    if type(max_files) is not int or max_files < 1 or max_files > 1000:
        raise HTTPException(400, "Quantidade de arquivos deve estar entre 1 e 1000.")
    # Identifica temporários antigos e seguros para uma futura proposta.
    candidates = [
        ("Temporários do usuário", os.environ.get("TEMP")),
        ("Temporários do Windows", str(Path(os.environ.get("WINDIR", r"C:\\Windows")) / "Temp")),
    ]

    # Limita a seleção e preserva arquivos recentes ou executáveis.
    min_age_seconds = 24 * 60 * 60
    excluded_extensions = {
        ".exe", ".msi", ".msp", ".msix", ".appx",
        ".dll", ".sys", ".com", ".bat", ".cmd", ".ps1",
        ".scr", ".drv", ".ocx",
    }
    cutoff_ns = time.time_ns() - (min_age_seconds * 1_000_000_000)

    files = []
    inaccessible = 0

    for label, raw_path in candidates:
        if not raw_path or len(files) >= max_files:
            continue

        root = Path(raw_path)

        try:
            if root.is_symlink() or not root.is_dir():
                continue
            root = root.resolve(strict=True)
        except (OSError, RuntimeError, ValueError):
            inaccessible += 1
            continue

        pending = [root]

        while pending and len(files) < max_files:
            current = pending.pop()

            try:
                with os.scandir(current) as entries:
                    for entry in entries:
                        if len(files) >= max_files:
                            break

                        try:
                            info = entry.stat(follow_symlinks=False)
                            attributes = getattr(info, "st_file_attributes", 0)

                            # Ignora links, pontos de reanálise e arquivos ocultos/de sistema.
                            if attributes & (0x400 | 0x2 | 0x4):
                                continue

                            if entry.is_dir(follow_symlinks=False):
                                pending.append(Path(entry.path))
                                continue

                            if not entry.is_file(follow_symlinks=False):
                                continue

                            file_path = Path(entry.path)

                            # Preserva executáveis, instaladores e arquivos recentes.
                            if file_path.suffix.lower() in excluded_extensions:
                                continue
                            if info.st_mtime_ns > cutoff_ns:
                                continue

                            files.append({
                                "path": str(file_path),
                                "location": label,
                                "size_bytes": info.st_size,
                                "modified_ns": info.st_mtime_ns,
                            })
                        except OSError:
                            inaccessible += 1
            except OSError:
                inaccessible += 1

    # Retorna somente candidatos filtrados, sem excluir arquivos.
    return {
        "success": True,
        "files": files,
        "count": len(files),
        "total_size_bytes": sum(item["size_bytes"] for item in files),
        "inaccessible": inaccessible,
        "limit": max_files,
        "minimum_age_hours": 24,
    }


def read_file(path):
    file = authorized_path(path)
    if not file.exists() or not file.is_file():
        raise HTTPException(404, "Arquivo não encontrado.")

    ext = file.suffix.lower()
    if ext not in TEXT_EXTENSIONS | {".pdf", ".docx", ".xlsx"}:
        raise HTTPException(415, "Formato não permitido para leitura.")
    if file.stat().st_size > MAX_READ_SIZE:
        raise HTTPException(413, "Arquivo muito grande para leitura.")

    try:
        if ext in TEXT_EXTENSIONS:
            content = file.read_text(encoding="utf-8")
        elif ext == ".pdf":
            reader = PdfReader(str(file))
            if reader.is_encrypted and not reader.decrypt(""):
                raise HTTPException(415, "PDF protegido por senha.")
            content = "\n\n".join(
                f"--- Página {i + 1} ---\n{page.extract_text() or '[Sem texto]'}"
                for i, page in enumerate(reader.pages)
            )
        elif ext == ".docx":
            doc = Document(str(file))
            parts = [x.text for x in doc.paragraphs if x.text]
            for table in doc.tables:
                for row in table.rows:
                    parts.append(" | ".join(cell.text for cell in row.cells))
            content = "\n".join(parts)
        else:
            workbook = load_workbook(str(file), read_only=True, data_only=True)
            try:
                parts = []
                for sheet in workbook.worksheets:
                    parts.append(f"--- Planilha: {sheet.title} ---")
                    for row in sheet.iter_rows(values_only=True):
                        if any(value is not None for value in row):
                            parts.append(" | ".join("" if v is None else str(v) for v in row))
                content = "\n".join(parts)
            finally:
                workbook.close()
    except HTTPException:
        raise
    except UnicodeDecodeError:
        raise HTTPException(415, "O arquivo não está codificado em UTF-8.")
    except Exception as exc:
        raise HTTPException(422, f"Não foi possível ler o arquivo: {exc}")

    return {"path": str(file), "content": content}


def create_file(path, content):
    file = authorized_path(path)

    if file.exists():
        raise HTTPException(409, "O arquivo já existe.")

    ext = file.suffix.lower()
    supported = TEXT_EXTENSIONS | {".pdf", ".docx", ".xlsx"}
    if ext not in supported:
        raise HTTPException(415, "Extensão não permitida.")

    if not isinstance(content, str) or len(content.encode("utf-8")) > MAX_READ_SIZE:
        raise HTTPException(413, "O conteúdo excede o limite permitido.")

    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(f".{file.stem}.{os.getpid()}.tmp{ext}")

    try:
        if ext in TEXT_EXTENSIONS:
            with temporary.open("xb") as output:
                output.write(content.encode("utf-8"))
                output.flush()
                os.fsync(output.fileno())

        elif ext == ".docx":
            doc = Document()
            for paragraph in content.splitlines():
                doc.add_paragraph(paragraph)
            doc.save(str(temporary))

        elif ext == ".pdf":
            styles = getSampleStyleSheet()
            story = []
            for paragraph in content.splitlines():
                story.append(Paragraph(escape(paragraph) or " ", styles["Normal"]))
                story.append(Spacer(1, 6))
            pdf = SimpleDocTemplate(str(temporary), pagesize=A4)
            pdf.build(story)

        else:
            try:
                data = json.loads(content)
            except json.JSONDecodeError:
                raise HTTPException(
                    400,
                    'Para criar XLSX, envie JSON com o formato {"sheets":[{"name":"Planilha1","rows":[["Coluna 1","Coluna 2"],["Valor 1","Valor 2"]]}]}'
                )

            if not isinstance(data, dict) or not isinstance(data.get("sheets"), list) or not data["sheets"]:
                raise HTTPException(400, "Estrutura XLSX inválida.")

            workbook = Workbook()
            workbook.remove(workbook.active)
            for sheet_data in data["sheets"]:
                if not isinstance(sheet_data, dict) or not isinstance(sheet_data.get("rows"), list):
                    raise HTTPException(400, "Dados de planilha inválidos.")
                name = str(sheet_data.get("name", "Planilha"))[:31]
                sheet = workbook.create_sheet(title=name)
                for row in sheet_data["rows"]:
                    if not isinstance(row, list):
                        raise HTTPException(400, "Cada linha da planilha deve ser uma lista.")
                    sheet.append(row)
            workbook.save(str(temporary))

        try:
            os.link(temporary, file)
        except FileExistsError:
            raise HTTPException(409, "O arquivo já existe.")

    finally:
        if temporary.exists():
            temporary.unlink()

    return {"success": True, "path": str(file)}


def edit_file(path, content, expected_hash=None):
    file = authorized_path(path)

    if not file.exists() or not file.is_file():
        raise HTTPException(404, "Arquivo não encontrado.")

    if file.suffix.lower() not in TEXT_EXTENSIONS:
        raise HTTPException(415, "Extensão não permitida.")

    if file.stat().st_size > MAX_READ_SIZE:
        raise HTTPException(413, "Arquivo muito grande para edição.")

    if not isinstance(content, str) or len(content.encode("utf-8")) > MAX_READ_SIZE:
        raise HTTPException(413, "O conteúdo novo excede o limite de edição.")
    original = file.read_bytes()
    actual_hash = hashlib.sha256(original).hexdigest()
    if not expected_hash or actual_hash != expected_hash:
        raise HTTPException(409, "O arquivo mudou desde a preparação. Prepare uma nova proposta antes de editar.")

    temporary = file.with_name(f".{file.name}.{os.getpid()}.tmp")
    try:
        with temporary.open("xb") as output:
            output.write(content.encode("utf-8"))
            output.flush()
            os.fsync(output.fileno())
        if hashlib.sha256(file.read_bytes()).hexdigest() != expected_hash:
            raise HTTPException(409, "O arquivo mudou durante a edição. Prepare uma nova proposta.")
        temporary.replace(file)
        if file.read_text(encoding="utf-8") != content:
            raise HTTPException(500, "A verificação após a gravação falhou.")
    finally:
        if temporary.exists():
            temporary.unlink()

    return {"success": True, "path": str(file)}


def create_folder(path):
    folder = authorized_path(path)

    if folder.exists():
        raise HTTPException(409, "Já existe um item com esse nome.")

    folder.mkdir(parents=True, exist_ok=False)

    return {"success": True, "path": str(folder)}


def move_file(source, destination):
    original = authorized_path(source)
    target = authorized_path(destination)

    if not original.exists():
        raise HTTPException(404, "Origem não encontrada.")

    if original == target or original in target.parents:
        raise HTTPException(400, "Não é possível mover uma pasta para dentro dela mesma.")

    # Permite mover arquivos para dentro de pastas existentes.
    if not original.is_dir() and target.is_dir():
        target = target / original.name
        if target.exists():
            raise HTTPException(409, "O destino já existe.")
    elif target.exists():
        raise HTTPException(409, "O destino já existe.")

    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(original), str(target))

    return {
        "success": True,
        "source": str(original),
        "destination": str(target),
    }


def delete_file(path):
    target = authorized_path(path)

    if not target.exists():
        raise HTTPException(404, "Item não encontrado.")

    if any(target == root for root in authorized_roots()):
        raise HTTPException(403, "Uma pasta autorizada não pode ser excluída como raiz.")

    send2trash(str(target))

    return {
        "success": True,
        "message": "Item enviado para a Lixeira.",
    }


def validate_download_url(url):
    parsed = urlparse(url)

    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(400, "Somente downloads por HTTPS são permitidos.")

    host = parsed.hostname.lower()

    if host in ("localhost", "localhost.localdomain"):
        raise HTTPException(403, "Endereço local não permitido.")

    try:
        addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise HTTPException(400, "Não foi possível localizar o servidor.")

    for address in addresses:
        ip = ipaddress.ip_address(address[4][0])

        if (
            ip.is_private or ip.is_loopback or ip.is_link_local
            or ip.is_reserved or ip.is_multicast
        ):
            raise HTTPException(403, "Endereço de rede não permitido.")


def download_file(url, destination):
    validate_download_url(url)
    target = authorized_path(destination)

    if target.exists():
        raise HTTPException(409, "Já existe um item com esse nome.")

    target.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".download", dir=target.parent)
    temporary = Path(temporary_name)

    try:
        with requests.get(
            url,
            stream=True,
            timeout=(10, 30),
            allow_redirects=False,
        ) as response:
            response.raise_for_status()

            if 300 <= response.status_code < 400:
                raise HTTPException(400, "Redirecionamentos não são permitidos.")

            total = 0

            with os.fdopen(descriptor, "wb") as output:
                descriptor = None
                for chunk in response.iter_content(chunk_size=65536):
                    if not chunk:
                        continue

                    total += len(chunk)

                    if total > MAX_DOWNLOAD_SIZE:
                        raise HTTPException(413, "Download excede o limite de 25 MB.")

                    output.write(chunk)

        try:
            os.link(temporary, target)
        except FileExistsError:
            raise HTTPException(409, "O destino já existe; nenhum arquivo foi sobrescrito.")

    except Exception:
        if descriptor is not None:
            os.close(descriptor)
        if temporary.exists():
            temporary.unlink()
        raise

    if temporary.exists():
        temporary.unlink()

    return {
        "success": True,
        "path": str(target),
        "size": total,
    }


def run_command(command, cwd=None):
    if not command or not isinstance(command, list):
        raise HTTPException(400, "Comando inválido.")

    if not all(isinstance(arg, str) for arg in command):
        raise HTTPException(400, "Argumentos inválidos.")

    if len(command) > 15 or any(len(arg) > 300 for arg in command):
        raise HTTPException(400, "Comando excede os limites permitidos.")

    executable = command[0].lower()

    if executable == "python":
        if command[1:] not in (["--version"], ["-m", "compileall", "."]):
            raise HTTPException(403, "Comando Python não autorizado.")

        final_command = [sys.executable] + command[1:]

    elif executable == "node":
        if command[1:] != ["--version"]:
            raise HTTPException(403, "Comando Node não autorizado.")

        executable_path = shutil.which("node")
        if not executable_path:
            raise HTTPException(503, "Node.js não encontrado.")

        final_command = [executable_path] + command[1:]

    elif executable == "npm":
        if command[1:] not in (["--version"], ["run", "build"], ["run", "test"]):
            raise HTTPException(403, "Comando npm não autorizado.")

        executable_path = shutil.which("npm")
        if not executable_path:
            raise HTTPException(503, "npm não encontrado.")

        final_command = [executable_path] + command[1:]

    else:
        raise HTTPException(403, "Esse programa não está na lista autorizada.")

    working_dir = authorized_path(cwd) if cwd else WORKSPACE.resolve()

    if not working_dir.is_dir():
        raise HTTPException(400, "A pasta de execução não existe.")

    try:
        result = subprocess.run(
            final_command,
            cwd=str(working_dir),
            capture_output=True,
            text=True,
            timeout=60,
            shell=False,
            check=False,
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(408, "O comando excedeu o limite de 60 segundos.")

    if result.returncode != 0:
        explanation = (result.stderr or result.stdout or "O processo terminou com erro.")[-1500:]
        raise HTTPException(400, f"O comando falhou (código {result.returncode}): {explanation}")

    return {
        "return_code": result.returncode,
        "stdout": result.stdout[-12000:],
        "stderr": result.stderr[-12000:],
    }


def cleanup_temp_files(snapshot_files):
    # Envia à Lixeira somente arquivos validados no snapshot.
    if not isinstance(snapshot_files, list) or not snapshot_files or len(snapshot_files) > 1000:
        raise HTTPException(400, "Snapshot de limpeza inválido.")

    roots = {
        "Temporários do usuário": os.environ.get("TEMP"),
        "Temporários do Windows": str(Path(os.environ.get("WINDIR", r"C:\Windows")) / "Temp"),
    }
    resolved_roots = {}

    for label, raw_root in roots.items():
        if raw_root:
            try:
                root = Path(raw_root).resolve(strict=True)
                if root.is_dir():
                    resolved_roots[label] = root
            except (OSError, RuntimeError, ValueError):
                continue

    excluded_extensions = {
        ".exe", ".msi", ".msp", ".msix", ".appx",
        ".dll", ".sys", ".com", ".bat", ".cmd", ".ps1",
        ".scr", ".drv", ".ocx",
    }
    cutoff_ns = time.time_ns() - (24 * 60 * 60 * 1_000_000_000)

    moved = 0
    failed = 0
    skipped = 0
    bytes_moved = 0

    for item in snapshot_files:
        try:
            if not isinstance(item, dict):
                skipped += 1
                continue

            label = item.get("location")
            root = resolved_roots.get(label)
            raw_path = item.get("path")
            expected_size = item.get("size_bytes")
            expected_mtime = item.get("modified_ns")

            if (
                root is None
                or not isinstance(raw_path, str)
                or not isinstance(expected_size, int)
                or isinstance(expected_size, bool)
                or not isinstance(expected_mtime, int)
                or isinstance(expected_mtime, bool)
            ):
                skipped += 1
                continue

            candidate = Path(raw_path)
            if not candidate.is_absolute():
                skipped += 1
                continue

            # Exige que o caminho esteja dentro da raiz original.
            try:
                relative = candidate.relative_to(root)
            except ValueError:
                skipped += 1
                continue

            if not relative.parts:
                skipped += 1
                continue

            current = root
            valid = True
            info = None

            # Revalida cada componente e rejeita links e pontos de reanálise.
            for index, part in enumerate(relative.parts):
                current = current / part
                info = os.lstat(current)
                attributes = getattr(info, "st_file_attributes", 0)

                if (
                    os.path.islink(current)
                    or attributes & (0x400 | 0x2 | 0x4)
                    or part.startswith(".")
                ):
                    valid = False
                    break

                is_last = index == len(relative.parts) - 1
                file_type = info.st_mode & 0o170000

                if not is_last and file_type != 0o040000:
                    valid = False
                    break
                if is_last and file_type != 0o100000:
                    valid = False
                    break

            if not valid or info is None:
                skipped += 1
                continue

            # Confere novamente identidade básica, idade e extensão.
            if (
                info.st_size != expected_size
                or info.st_mtime_ns != expected_mtime
                or info.st_mtime_ns > cutoff_ns
                or current.suffix.lower() in excluded_extensions
            ):
                skipped += 1
                continue

            resolved_file = current.resolve(strict=True)
            resolved_file.relative_to(root)

            # Usa a Lixeira; nunca remove permanentemente o arquivo.
            send2trash(str(resolved_file))
            moved += 1
            bytes_moved += info.st_size

        except Exception:
            failed += 1

    return {
        "success": failed == 0,
        "moved_to_trash": moved,
        "failed": failed,
        "skipped": skipped,
        "bytes_moved": bytes_moved,
    }
def get_system_info():
    # Reune informações de hardware, mem?ria e sistema operacional.
    memory = psutil.virtual_memory()
    volumes = []
    volume_errors = 0
    seen_mountpoints = set()

    # Consulta os volumes acesseveis sem repetir pontos de montagem.
    for partition in psutil.disk_partitions(all=False):
        mountpoint = partition.mountpoint
        normalized = os.path.normcase(mountpoint)
        if normalized in seen_mountpoints or 'cdrom' in partition.opts.casefold():
            continue
        seen_mountpoints.add(normalized)
        try:
            usage = psutil.disk_usage(mountpoint)
            volumes.append({
                'device': partition.device,
                'mountpoint': mountpoint,
                'filesystem': partition.fstype or 'N?o informado',
                'total_gb': round(usage.total / (1024 ** 3), 2),
                'used_gb': round(usage.used / (1024 ** 3), 2),
                'free_gb': round(usage.free / (1024 ** 3), 2),
                'percent': usage.percent,
            })
        except (OSError, PermissionError):
            volume_errors += 1

    # Consulta GPU, placa-mae e sensores dispon?veis pelo Windows.
    # Consulta discos fisicos sem modificar configuracoes do Windows.
    physical_disks = []
    disk_script = (
        "$physical = @(Get-PhysicalDisk -ErrorAction SilentlyContinue); "
        "$disks = @(Get-CimInstance Win32_DiskDrive | ForEach-Object { "
        "$disk = $_; "
        "$match = $physical | Where-Object { $_.FriendlyName -eq $disk.Model } | Select-Object -First 1; "
        "$media = $null; if ($match) { $media = [string]$match.MediaType }; "
        "[pscustomobject]@{model=$disk.Model; manufacturer=$disk.Manufacturer; "
        "interface_type=$disk.InterfaceType; media_type=$media; "
        "status=$disk.Status; size_bytes=[int64]$disk.Size} }); "
        "$disks | ConvertTo-Json -Compress -Depth 4"
    )
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-Command", disk_script],
            capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=15,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode == 0 and result.stdout.strip():
            disk_data = json.loads(result.stdout.strip())
            if isinstance(disk_data, dict):
                disk_data = [disk_data]
            for item in disk_data if isinstance(disk_data, list) else []:
                size_bytes = item.get("size_bytes")
                physical_disks.append({
                    "model": item.get("model"),
                    "manufacturer": item.get("manufacturer"),
                    "interface_type": item.get("interface_type"),
                    "media_type": item.get("media_type"),
                    "status": item.get("status"),
                    "size_gb": round(int(size_bytes) / (1024 ** 3), 2) if size_bytes else None,
                })
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError, TypeError, ValueError):
        pass

    hardware = {
        'gpu': None,
        'motherboard': None,
        'temperature_c': None,
    }
    hardware_script = (
        "$gpu = Get-CimInstance Win32_VideoController | "
        "Select-Object -First 1 Name,AdapterRAM,DriverVersion; "
        "$board = Get-CimInstance Win32_BaseBoard | "
        "Select-Object -First 1 Manufacturer,Product,Version; "
        "$sensor = Get-CimInstance -Namespace root/wmi "
        "-ClassName MSAcpi_ThermalZoneTemperature "
        "-ErrorAction SilentlyContinue | Select-Object -First 1; "
        "$temp = $null; "
        "if ($sensor -and $sensor.CurrentTemperature) { "
        "$temp = [math]::Round(($sensor.CurrentTemperature / 10) - 273.15, 1) }; "
        "[pscustomobject]@{gpu=$gpu; motherboard=$board; temperature_c=$temp} | "
        "ConvertTo-Json -Compress -Depth 4"
    )
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-Command", hardware_script],
            capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=15, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode == 0 and result.stdout.strip():
            hardware = json.loads(result.stdout.strip())
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        pass

    # Consulta temperaturas adicionais pela biblioteca de sensores, se dispon?vel.
    gpu_temperature = None
    monitor = None
    try:
        from HardwareMonitor.Util import OpenComputer

        monitor = OpenComputer(cpu=True, gpu=True, motherboard=True)
        monitor.Update()

        for device in monitor.Hardware:
            if "AMD Radeon RX 580" in str(device.Name):
                for sensor in device.Sensors:
                    if str(sensor.SensorType) == "Temperature" and sensor.Value is not None:
                        if "GPU Core" in str(sensor.Name):
                            gpu_temperature = round(float(sensor.Value), 1)
                            break
                break
    except Exception:
        pass
    finally:
        if monitor is not None:
            try:
                monitor.Close()
            except Exception:
                pass

    gpu = hardware.get('gpu') or {}
    board = hardware.get('motherboard') or {}

    # Converte a memoria de video reportada pelo Windows para GB.
    video_memory = gpu.get('AdapterRAM')
    video_memory_gb = round(video_memory / (1024 ** 3), 2) if video_memory else None

    # Coleta nucleos e frequencias informados pelo sistema.
    cpu_frequency = psutil.cpu_freq()
    cpu_physical_cores = psutil.cpu_count(logical=False)
    cpu_logical_cores = psutil.cpu_count(logical=True)

    return {
        'success': True,
        'computer': platform.node(),
        'operating_system': platform.system(),
        'os_version': platform.version(),
        'processor': platform.processor() or 'Não informado',
        'cpu_cores': os.cpu_count(),
        'cpu_physical_cores': cpu_physical_cores,
        'cpu_logical_cores': cpu_logical_cores,
        'cpu_frequency_ghz': round(cpu_frequency.current / 1000, 2) if cpu_frequency else None,
        'cpu_max_frequency_ghz': round(cpu_frequency.max / 1000, 2) if cpu_frequency and cpu_frequency.max else None,
        'cpu_usage': psutil.cpu_percent(interval=0.3),
        'ram_total_gb': round(memory.total / (1024 ** 3), 2),
        'ram_used_gb': round(memory.used / (1024 ** 3), 2),
        'ram_free_gb': round(memory.available / (1024 ** 3), 2),
        'ram_percent': memory.percent,
        'volumes': volumes,
        'physical_disks': physical_disks,
        'volume_errors': volume_errors,
        'gpu_name': gpu.get('Name'),
        'gpu_memory_gb': video_memory_gb,
        'gpu_driver_version': gpu.get('DriverVersion'),
        'motherboard_manufacturer': board.get('Manufacturer'),
        'motherboard_model': board.get('Product'),
        'motherboard_version': board.get('Version'),
        'temperature_c': hardware.get('temperature_c'),
        'gpu_temperature_c': gpu_temperature,
    }

def execute_action(action, arguments):
    if action == 'get_system_info':
        return get_system_info()


    if action == "list_files":
        return list_files(arguments.get("path", "."))

    if action == "read_file":
        return read_file(arguments["path"])

    if action == "create_file":
        return create_file(arguments["path"], arguments["content"])

    if action == "edit_file":
        return edit_file(arguments["path"], arguments["content"], arguments.get("expected_hash"))

    if action == "create_folder":
        return create_folder(arguments["path"])

    if action == "move_file":
        return move_file(arguments["source"], arguments["destination"])

    if action == "delete_file":
        return delete_file(arguments["path"])

    if action == "download_file":
        return download_file(arguments["url"], arguments["destination"])

    if action == "run_command":
        return run_command(arguments["command"], arguments.get("cwd"))

    # Encaminha a análise somente leitura dos arquivos temporários.
    if action == "analyze_system_cleanup":
        return analyze_system_cleanup()
    # Permite consultar os drivers instalados e atualizações disponíveis.
    if action == "list_drivers":
        return list_drivers()
    if action == "search_driver_updates":
        return search_driver_updates()

    # Encaminha a instalação de uma atualização validada pelo Windows Update.
    if action == "install_driver_update":
        return install_driver_update(
            arguments.get("update_id"),
            arguments.get("revision"),
        )

    # Permite consultar os aplicativos instalados pelo WinGet.
    if action == "list_installed_apps":
        return list_installed_apps()

    if action == "search_apps":
        return search_apps(arguments["query"])

    if action == "install_app":
        return install_app(arguments["package_id"])

    # Encaminha a desinstalação após a confirmação da API.
    if action == "uninstall_app":
        return uninstall_app(arguments["package_id"])
    raise HTTPException(400, "Ferramenta desconhecida.")
import re

WINGET_SEARCHED_IDS = set()
MAX_APP_SEARCH_RESULTS = 100


def get_winget_path():
    executable = shutil.which("winget")
    if not executable:
        raise HTTPException(503, "WinGet não encontrado.")
    return executable


def search_apps(query):
    if not isinstance(query, str) or not query.strip() or len(query) > 100:
        raise HTTPException(400, "Termo de pesquisa inválido.")

    search_term = query.strip()

    if "." in search_term and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]*", search_term):
        search_args = ["--id", search_term, "--exact"]
    else:
        search_args = ["--query", search_term]

    command = [
        get_winget_path(), "search",
        *search_args,
        "--source", "winget",
        "--count", str(MAX_APP_SEARCH_RESULTS),
        "--accept-source-agreements",
        "--disable-interactivity",
    ]

    try:
        result = subprocess.run(
            command, capture_output=True, text=True,
            timeout=45, shell=False, check=False,
            encoding="utf-8", errors="replace",
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(408, "Tempo limite da pesquisa.")

    if result.returncode != 0:
        raise HTTPException(400, (result.stderr or result.stdout)[-1200:])

    apps = []
    WINGET_SEARCHED_IDS.clear()

    for line in result.stdout.splitlines():
        if "." in search_term and search_term in line:
            package_id = search_term
            id_position = line.find(package_id)
            name = line[:id_position].strip()
            version = line[id_position + len(package_id):].strip()
            if not name or not version:
                continue
        else:
            columns = re.split(r"\s{2,}", line.strip())
            if len(columns) < 3:
                continue

            name, package_id, version = columns[:3]

        version = version.split(" Moniker:", 1)[0].split(" ProductCode:", 1)[0].strip()

        if package_id.lower() == "id":
            continue

        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]*", package_id):
            continue

        WINGET_SEARCHED_IDS.add(package_id)
        apps.append({
            "name": name,
            "id": package_id,
            "version": version,
            "source": "winget",
        })

    def language_priority(app):
        name = app["name"].casefold()
        package_id = app["id"].casefold()

        if "pt-br" in name or package_id.endswith(".pt-br"):
            return 0
        if "msix" in name or package_id.endswith(".msix"):
            return 2
        if re.search(r"\\([a-z]{2,3}(?:-[a-z]{2})?\\)$", name):
            return 3
        return 1

    apps.sort(key=language_priority)

    return {"query": query.strip(), "count": len(apps), "apps": apps}


def install_app(package_id):
    if not isinstance(package_id, str) or package_id not in WINGET_SEARCHED_IDS:
        raise HTTPException(403, "Aplicativo não encontrado em pesquisa recente.")

    winget = get_winget_path()

    installed = subprocess.run(
        [winget, "list", "--id", package_id, "--exact",
         "--source", "winget", "--disable-interactivity"],
        capture_output=True, text=True, timeout=60,
        shell=False, check=False, encoding="utf-8", errors="replace",
    creationflags=NO_WINDOW,
    )

    if installed.returncode != 0 and (installed.returncode & 0xFFFFFFFF) != 0x8A150014:
        raise HTTPException(400, "Não foi possível verificar se o aplicativo já está instalado.")

    installed_lines = installed.stdout.splitlines()
    already_installed = any(
        package_id.casefold() in line.casefold()
        for line in installed_lines
    )

    if already_installed:
        WINGET_SEARCHED_IDS.discard(package_id)
        return {
            "success": True,
            "already_installed": True,
            "package_id": package_id,
            "message": f"O aplicativo já está instalado: {package_id}",
            "output": installed.stdout[-3000:],
        }

    validation = subprocess.run(
        [winget, "show", "--id", package_id, "--exact",
         "--source", "winget", "--accept-source-agreements",
         "--disable-interactivity"],
        capture_output=True, text=True, timeout=60,
        shell=False, check=False, encoding="utf-8", errors="replace",
    creationflags=NO_WINDOW,
    )

    if validation.returncode != 0:
        raise HTTPException(400, "Pacote não validado pelo WinGet.")

    result = subprocess.run(
        [winget, "install", "--id", package_id, "--exact",
         "--source", "winget", "--accept-source-agreements",
         "--accept-package-agreements", "--disable-interactivity"],
        capture_output=True, text=True, timeout=900,
        shell=False, check=False, encoding="utf-8", errors="replace",
    creationflags=NO_WINDOW,
    )

    if result.returncode != 0:
        raise HTTPException(400, (result.stderr or result.stdout)[-1500:])

    WINGET_SEARCHED_IDS.discard(package_id)

    return {
        "success": True,
        "already_installed": False,
        "package_id": package_id,
        "message": f"Instalação concluída: {package_id}",
        "output": result.stdout[-3000:],
    }




def list_installed_apps():
    # Consulta os programas instalados com os detalhes do WinGet.
    winget = get_winget_path()

    try:
        result = subprocess.run(
            [winget, "list", "--source", "winget", "--details",
             "--output-locale", "pt-BR", "--disable-interactivity"],
            capture_output=True,
            text=True,
            timeout=90,
            shell=False,
            check=False,
            encoding="utf-8",
            errors="replace",
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(408, "A listagem excedeu 90 segundos.")

    if result.returncode != 0:
        explanation = (result.stderr or result.stdout or "Erro desconhecido.")[-1500:]
        raise HTTPException(400, f"Não foi possível listar os aplicativos: {explanation}")

    # Cada aplicativo começa com número, nome e ID entre colchetes.
    apps = []
    current = None

    for line in result.stdout.splitlines():
        header = re.match(r"^\(\d+/\d+\)\s*(.*?)\s+\[([^\]]+)\]\s*$", line.strip())

        if header:
            if current:
                apps.append(current)

            current = {
                "name": header.group(1).strip(),
                "id": header.group(2).strip(),
                "version": None,
                "local_id": None,
                "installer_type": None,
                "scope": None,
                "source": None,
            }
            continue

        if not current or ":" not in line:
            continue

        key, value = [part.strip() for part in line.split(":", 1)]
        normalized_key = key.casefold()

        # Captura os campos detalhados sem confundir as colunas.
        if normalized_key.startswith("vers"):
            current["version"] = value
        elif normalized_key.startswith("identificador local"):
            current["local_id"] = value
        elif normalized_key.startswith("categoria do instalador"):
            current["installer_type"] = value
        elif normalized_key.startswith("escopo da instalação"):
            current["scope"] = value
        elif normalized_key.startswith("fonte de origem"):
            current["source"] = value

    if current:
        apps.append(current)

    return {
        "success": True,
        "count": len(apps),
        "apps": apps[:200],
    }


def uninstall_app(package_id):
    # Valida o ID e impede comandos ou identificadores inesperados.
    if not isinstance(package_id, str) or not re.fullmatch(
        r"[A-Za-z0-9][A-Za-z0-9._+-]*", package_id
    ):
        raise HTTPException(400, "ID do aplicativo inválido.")

    # Protege bibliotecas, runtimes e componentes essenciais do Windows.
    protected_prefixes = (
        "microsoft.vclibs",
        "microsoft.net.native",
        "microsoft.ui.xaml",
        "microsoft.windowsappruntime",
        "microsoft.vcredist",
        "microsoft.edgewebview2",
        "microsoft.windowsdefender",
        "microsoft.windows.sechealthui",
        "microsoft.windowsstore",
    )
    protected_names = (
        "visual c++",
        "webview2 runtime",
        ".net runtime",
        ".net native",
        "windows app runtime",
        "windows security",
        "windows defender",
    )

    # Reconsulta os aplicativos para evitar usar uma listagem antiga.
    listing = list_installed_apps()
    matches = [
        app for app in listing.get("apps", [])
        if isinstance(app, dict)
        and isinstance(app.get("id"), str)
        and app["id"].casefold() == package_id.casefold()
    ]

    if not matches:
        raise HTTPException(404, "O aplicativo não consta mais na lista de instalados.")

    if len(matches) != 1:
        raise HTTPException(
            409,
            "O ID corresponde a mais de um registro instalado. A desinstalação foi bloqueada por ambiguidade.",
        )

    app = matches[0]
    normalized_id = app["id"].casefold()
    # Trata nomes ausentes sem interromper as validações de segurança.
    normalized_name = str(app.get("name") or "").casefold()

    if (
        normalized_id.startswith(protected_prefixes)
        or any(term in normalized_name for term in protected_names)
    ):
        raise HTTPException(
            403,
            "Este componente é protegido por segurança e não pode ser desinstalado por esta ferramenta.",
        )

    # Executa somente a desinstalação exata, sem modo forçado ou silencioso.
    winget = get_winget_path()
    try:
        result = subprocess.run(
            [
                winget, "uninstall",
                "--id", app["id"],
                "--exact",
                "--source", "winget",
                "--disable-interactivity",
            ],
            capture_output=True,
            text=True,
            timeout=900,
            shell=False,
            check=False,
            encoding="utf-8",
            errors="replace",
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(408, "A desinstalação excedeu o tempo limite.")

    if result.returncode != 0:
        raise HTTPException(
            400,
            (result.stderr or result.stdout or "Falha na desinstalação.")[-1500:],
        )

    # Confirma se o aplicativo deixou de aparecer como instalado.
    verification = list_installed_apps()
    still_installed = any(
        isinstance(item, dict)
        and isinstance(item.get("id"), str)
        and item["id"].casefold() == app["id"].casefold()
        for item in verification.get("apps", [])
    )

    if still_installed:
        return {
            "success": False,
            "package_id": app["id"],
            "message": "O WinGet terminou, mas o aplicativo ainda aparece na lista de instalados.",
            "output": result.stdout[-3000:],
        }

    return {
        "success": True,
        "package_id": app["id"],
        "name": app.get("name"),
        "message": f"Desinstalação concluída: {app.get('name', app['id'])}.",
        "output": result.stdout[-3000:],
    }



def list_drivers():
    """Consulta drivers instalados e identifica os dispositivos correspondentes."""
    powershell = shutil.which("powershell.exe") or shutil.which("powershell")
    if not powershell:
        powershell = shutil.which("pwsh")
    if not powershell:
        raise HTTPException(503, "PowerShell não encontrado.")

    # Cruza os drivers assinados com o estado dos dispositivos PnP.
    script = r"""
$ErrorActionPreference = 'Stop'
$drivers = @(Get-CimInstance -ClassName Win32_PnPSignedDriver)
# Desativa consultas complementares para acelerar o inventário principal.
$deviceMap = @{}
$entityMap = @{}
$pnpIdMap = @{}
$output = @(
    foreach ($driver in $drivers) {
        $id = [string]$driver.DeviceID
        $device = $deviceMap[$id]
        $entity = $entityMap[$id]

        # Recupera os IDs de um mapa preenchido em uma única consulta.
        $hardwareIds = @()
        $compatibleIds = @()
        if ($pnpIdMap.ContainsKey($id)) {
            $hardwareIds = @($pnpIdMap[$id].HardwareIds)
            $compatibleIds = @($pnpIdMap[$id].CompatibleIds)
        }
        $problemCode = if ($entity) { [int]$entity.ConfigManagerErrorCode } else { $null }
        $problem = if ($device -and $device.Problem) {
            [string]$device.Problem
        } elseif ($null -ne $problemCode -and $problemCode -eq 24) {
            'CM_PROB_DEVICE_NOT_THERE'
        } elseif ($null -ne $problemCode -and $problemCode -eq 0) {
            'CM_PROB_NONE'
        } elseif ($null -ne $problemCode) {
            "CM_PROB_CODE_$problemCode"
        } else {
            $null
        }
        [PSCustomObject]@{
            name = $driver.DeviceName
            manufacturer = $driver.Manufacturer
            provider = $driver.DriverProviderName
            version = $driver.DriverVersion
            date = $driver.DriverDate
            inf = $driver.InfName
            signed = $driver.IsSigned
            class = $driver.DeviceClass
            device_id = $id
            hardware_ids = @($hardwareIds)
            compatible_ids = @($compatibleIds)
            status = if ($device) { $device.Status } else { $null }
            problem_code = $problemCode
            problem = $problem
        }
    }
)
ConvertTo-Json -InputObject @($output) -Depth 3 -Compress
"""

    try:
        result = subprocess.run(
            [powershell, "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=120, shell=False,
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "A consulta de drivers excedeu o tempo limite.")
    except OSError as exc:
        raise HTTPException(503, f"Não foi possível consultar drivers: {exc}")

    if result.returncode != 0:
        raise HTTPException(503, f"Falha ao consultar drivers: {(result.stderr or '')[-1200:]}")

    try:
        raw = json.loads(result.stdout.strip() or "[]")
    except json.JSONDecodeError:
        raise HTTPException(502, "O Windows retornou dados de drivers inválidos.")

    if isinstance(raw, dict):
        raw = [raw]

    drivers = []
    for item in raw:
        if not isinstance(item, dict):
            continue

        # Converte a data WMI para um formato legível.
        driver_date = item.get("date")
        if isinstance(driver_date, str):
            match = re.search(r"/Date\((\d+)(?:[+-]\d+)?\)/", driver_date)
            if match:
                try:
                    driver_date = datetime.fromtimestamp(
                        int(match.group(1)) / 1000, tz=timezone.utc
                    ).strftime("%d/%m/%Y")
                except (ValueError, OverflowError, OSError):
                    driver_date = "Desconhecida"

        # Classifica registros especiais sem presumir que sejam hardware físico.
        device_id = item.get("device_id") or "N/D"
        software_records = {
            "OneNote (Desktop)",
            "OneNote for Windows 10",
            "Microsoft XPS Document Writer",
            "Microsoft Print to PDF",
            "Fax",
        }

        if device_id.upper() == r"HTREE\ROOT\0":
            record_type = "Componente interno do Windows"
        elif device_id in software_records:
            record_type = "Registro de software/compatibilidade"
        elif item.get("name") and item.get("class"):
            record_type = "Dispositivo identificado"
        else:
            record_type = "Registro sem identificação suficiente"

        drivers.append({
            "name": item.get("name") or "Dispositivo sem nome",
            "manufacturer": item.get("manufacturer") or "Desconhecido",
            "provider": item.get("provider") or "Desconhecido",
            "version": item.get("version") or "Desconhecida",
            "date": driver_date or "Desconhecida",
            "inf": item.get("inf") or "N/D",
            "signed": item.get("signed"),
            "class": item.get("class") or "N/D",
            "device_id": device_id,
            "record_type": record_type,
            # Preserva o código e a descrição do problema informados pelo Windows.
            "problem_code": item.get("problem_code"),
            "problem": item.get("problem") or "Não informado",
            "status": item.get("status") or "Não informado",
        })

    return {
        "success": True,
        "count": len(drivers),
        "drivers": drivers[:1000],
        "truncated": len(drivers) > 1000,
    }
def get_driver_hardware_ids(device_id: str):
    """Consulta os IDs de hardware de um único dispositivo PnP."""
    # Valida o identificador antes de utilizá-lo em uma consulta PowerShell.
    if not isinstance(device_id, str) or not device_id.strip() or len(device_id) > 512:
        raise HTTPException(400, "Identificador de dispositivo inválido.")

    powershell = shutil.which("powershell.exe") or shutil.which("powershell")
    if not powershell:
        powershell = shutil.which("pwsh")
    if not powershell:
        raise HTTPException(503, "PowerShell não encontrado.")

    # Passa o ID por variável de ambiente para evitar interpolação no script.
    env = os.environ.copy()
    env["NOVA_DRIVER_DEVICE_ID"] = device_id.strip()

    script = r"""
$ErrorActionPreference = 'Stop'
$id = [Environment]::GetEnvironmentVariable('NOVA_DRIVER_DEVICE_ID')

# Confirma que o dispositivo consta no inventário de drivers instalados.
$driver = Get-CimInstance -ClassName Win32_PnPSignedDriver |
    Where-Object { [string]$_.DeviceID -eq $id } |
    Select-Object -First 1

if (-not $driver) {
    # Usa um código específico para identificar dispositivo ausente.
    exit 44
}

# Consulta somente as propriedades do dispositivo selecionado.
$hardware = @()
$compatible = @()

try {
    $hardware = @((Get-PnpDeviceProperty -InstanceId $id `
        -KeyName 'DEVPKEY_Device_HardwareIds' -ErrorAction Stop).Data)
} catch {}

try {
    $compatible = @((Get-PnpDeviceProperty -InstanceId $id `
        -KeyName 'DEVPKEY_Device_CompatibleIds' -ErrorAction Stop).Data)
} catch {}

[PSCustomObject]@{
    success = $true
    device_id = $id
    name = $driver.DeviceName
    hardware_ids = @($hardware | Where-Object { $_ } | ForEach-Object { [string]$_ })
    compatible_ids = @($compatible | Where-Object { $_ } | ForEach-Object { [string]$_ })
} | ConvertTo-Json -Depth 4 -Compress
"""

    try:
        result = subprocess.run(
            [powershell, "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=30, shell=False, env=env,
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "A consulta dos IDs de hardware excedeu o tempo limite.")
    except OSError as exc:
        raise HTTPException(503, f"Não foi possível consultar o dispositivo: {exc}")

    if result.returncode != 0:
        error = (result.stderr or "").strip()
        if result.returncode == 44:
            raise HTTPException(404, "Dispositivo não encontrado no inventário.")
        raise HTTPException(503, f"Falha ao consultar IDs de hardware: {error[-1000:]}")

    try:
        data = json.loads(result.stdout.strip())
    except json.JSONDecodeError:
        raise HTTPException(502, "O Windows retornou dados de hardware inválidos.")

    if not isinstance(data, dict) or not data.get("success"):
        raise HTTPException(502, "Resposta inválida na consulta de hardware.")

    return data

def search_driver_updates():
    """Busca atualizações de drivers oferecidas pelo Windows Update."""
    powershell = shutil.which("powershell.exe") or shutil.which("powershell")
    if not powershell:
        powershell = shutil.which("pwsh")
    if not powershell:
        raise HTTPException(503, "PowerShell não encontrado.")

    # Pesquisa somente atualizações de drivers; não baixa nem instala nada.
    script = r"""
$ErrorActionPreference = 'Stop'
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$result = $searcher.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
$updates = @()
foreach ($update in $result.Updates) {
    $updates += [PSCustomObject]@{
        title = $update.Title
        description = $update.Description
        update_id = $update.Identity.UpdateID
        revision = $update.Identity.RevisionNumber
        downloaded = $update.IsDownloaded
        driver_manufacturer = $update.DriverManufacturer
        driver_model = $update.DriverModel
        driver_provider = $update.DriverProvider
        driver_version = $update.DriverVerVersion
        driver_date = $update.DriverVerDate
        # Metadados oficiais para identificar a compatibilidade do dispositivo.
        driver_hardware_id = $update.DriverHardwareID
        driver_class = $update.DriverClass
        device_status = $update.DeviceStatus
        device_problem_number = $update.DeviceProblemNumber
    }
}
ConvertTo-Json -InputObject $updates -Depth 4 -Compress
"""
    try:
        result = subprocess.run(
            [powershell, "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=180, shell=False,
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "A busca de atualizações excedeu o tempo limite.")
    except OSError as exc:
        raise HTTPException(503, f"Não foi possível iniciar a busca: {exc}")

    if result.returncode != 0:
        raise HTTPException(503, f"Falha na busca do Windows Update: {(result.stderr or '')[-1500:]}")

    try:
        raw = json.loads(result.stdout.strip() or "[]")
    except json.JSONDecodeError:
        raise HTTPException(502, "O Windows retornou atualizações em formato inválido.")

    if isinstance(raw, dict):
        raw = [raw]

    updates = [item for item in raw if isinstance(item, dict)]
    return {
        "success": True,
        "count": len(updates),
        "updates": updates[:200],
        "truncated": len(updates) > 200,
        "source": "Windows Update",
    }



def install_driver_update(update_id, revision):
    """Instala uma atualização específica oferecida pelo Windows Update."""
    import re as _re
    import uuid as _uuid

    # Aceita somente GUID válido e número inteiro positivo de revisão.
    if not isinstance(update_id, str) or not _re.fullmatch(
        r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
        update_id,
    ):
        raise HTTPException(400, "Identificador da atualização inválido.")

    try:
        normalized_id = str(_uuid.UUID(update_id))
    except ValueError:
        raise HTTPException(400, "Identificador da atualização inválido.")

    if isinstance(revision, bool) or not _re.fullmatch(r"[1-9][0-9]{0,9}", str(revision)):
        raise HTTPException(400, "Revisão da atualização inválida.")

    revision = int(revision)

    # Localiza o PowerShell sem depender de um caminho fixo.
    powershell = shutil.which("powershell.exe") or shutil.which("powershell")
    if not powershell:
        powershell = shutil.which("pwsh")
    if not powershell:
        raise HTTPException(503, "PowerShell não encontrado.")

    # Mantém os backups na pasta persistente da NOVA-AI.
    backup_root = DATA_DIR / "driver_backups"
    try:
        backup_root.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise HTTPException(503, f"Não foi possível preparar a pasta de backup: {exc}")

    # Os valores interpolados no script já foram validados acima.
    script = f"""
$ErrorActionPreference = 'Stop'
$expectedUpdateId = '{normalized_id}'
$expectedRevision = {revision}
$stage = 'validacao'
$installationStarted = $false

try {{
    # Exige privilégios administrativos antes de alterar drivers.
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {{
        throw 'Inicie a NOVA-AI como administrador para instalar atualizações de drivers.'
    }}

    # Confere novamente se a atualização exata continua disponível.
    $stage = 'validacao_atualizacao'
    $session = New-Object -ComObject Microsoft.Update.Session
    $searcher = $session.CreateUpdateSearcher()
    $search = $searcher.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
    $selected = $null

    foreach ($candidate in $search.Updates) {{
        if (($candidate.Identity.UpdateID -ieq $expectedUpdateId) -and
            ([int]$candidate.Identity.RevisionNumber -eq $expectedRevision)) {{
            $selected = $candidate
            break
        }}
    }}

    if ($null -eq $selected) {{
        throw 'A atualização não está mais disponível ou sua revisão mudou. Faça uma nova pesquisa.'
    }}

    # Exporta os drivers existentes antes de permitir qualquer instalação.
    $stage = 'backup'
    $backupName = (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + [Guid]::NewGuid().ToString('N')
    $backupPath = Join-Path $env:NOVA_DRIVER_BACKUP_ROOT $backupName
    New-Item -ItemType Directory -Path $backupPath -Force | Out-Null

    $pnputil = Join-Path $env:WINDIR 'System32\\pnputil.exe'
    if (-not (Test-Path -LiteralPath $pnputil)) {{
        throw 'O utilitário pnputil não foi encontrado neste Windows.'
    }}

    $backupOutput = (& $pnputil /export-driver '*' $backupPath 2>&1 | Out-String)
    $backupExitCode = $LASTEXITCODE
    $backupFiles = @(Get-ChildItem -LiteralPath $backupPath -File -Recurse -ErrorAction SilentlyContinue)

    if (($backupExitCode -ne 0) -or ($backupFiles.Count -eq 0)) {{
        throw "O backup dos drivers não foi concluído. Instalação cancelada. $backupOutput"
    }}

    # Baixa somente a atualização validada e incluída na coleção.
    $stage = 'download'
    $collection = New-Object -ComObject Microsoft.Update.UpdateColl
    [void]$collection.Add($selected)

    if (-not $selected.IsDownloaded) {{
        $downloader = $session.CreateUpdateDownloader()
        $downloader.Updates = $collection
        $downloadResult = $downloader.Download()

        if (($downloadResult.ResultCode -ne 2) -or (-not $selected.IsDownloaded)) {{
            throw "O download não foi concluído. Código: $($downloadResult.ResultCode)"
        }}
    }}

    # Instala exclusivamente a atualização selecionada.
    $stage = 'instalacao'
    $installer = $session.CreateUpdateInstaller()
    $installer.Updates = $collection
    $installationStarted = $true
    $installResult = $installer.Install()

    if ($installResult.ResultCode -ne 2) {{
        throw "A instalação não foi concluída com sucesso. Código: $($installResult.ResultCode)"
    }}

    # Confirma no Windows Update se a atualização passou a constar como instalada.
    $stage = 'verificacao'
    $verifySearcher = $session.CreateUpdateSearcher()
    $verified = $verifySearcher.Search("IsInstalled=1 and Type='Driver'")
    $isInstalled = $false

    foreach ($item in $verified.Updates) {{
        if (($item.Identity.UpdateID -ieq $expectedUpdateId) -and
            ([int]$item.Identity.RevisionNumber -eq $expectedRevision)) {{
            $isInstalled = $true
            break
        }}
    }}

    if (-not $isInstalled) {{
        throw 'O Windows não confirmou a atualização como instalada. Verifique o dispositivo antes de tentar novamente.'
    }}

    $payload = [PSCustomObject]@{{
        success = $true
        message = 'Atualização de driver instalada e confirmada pelo Windows Update.'
        update_id = $expectedUpdateId
        revision = $expectedRevision
        backup_path = $backupPath
        reboot_required = [bool]$installResult.RebootRequired
        stage = 'concluida'
        installation_may_be_partial = $false
    }}
}}
catch {{
    # Registra detalhes tecnicos para facilitar o diagnostico pela NOVA-AI.
    $payload = [PSCustomObject]@{{
        success = $false
        message = $_.Exception.Message
        error_category = $_.CategoryInfo.Category.ToString()
        error_id = $_.FullyQualifiedErrorId
        exception_type = $_.Exception.GetType().FullName
        update_id = $expectedUpdateId
        revision = $expectedRevision
        stage = $stage
        installation_may_be_partial = $installationStarted
    }}
}}

# Identifica a linha JSON para separar mensagens auxiliares do resultado.
Write-Output ('NOVA_RESULT:' + (ConvertTo-Json -InputObject $payload -Depth 5 -Compress))
"""

    # Executa o procedimento com tempo limite e sem abrir um shell intermediário.
    env = os.environ.copy()
    env["NOVA_DRIVER_BACKUP_ROOT"] = str(backup_root.resolve())

    try:
        result = subprocess.run(
            [powershell, "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=1800,
            shell=False,
            env=env,
        creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        # Informa que o estado da instalação precisa ser verificado antes de repetir.
        raise HTTPException(
            504,
            "Tempo limite excedido. A instalação pode ter sido iniciada parcialmente. Verifique o Windows Update antes de tentar novamente.",
        )
    except OSError as exc:
        raise HTTPException(503, f"Não foi possível iniciar a instalação: {exc}")

    # Localiza somente o JSON identificado pelo marcador do NOVA-AI.
    result_line = next(
        (
            line[len("NOVA_RESULT:"):]
            for line in (result.stdout or "").splitlines()
            if line.startswith("NOVA_RESULT:")
        ),
        None,
    )

    if result.returncode != 0:
        return {
            "success": False,
            "message": f"Falha inesperada no processo do Windows: {(result.stderr or result.stdout or '')[-1500:]}",
            "stage": "processo",
            "installation_may_be_partial": True,
        }

    if not result_line:
        raise HTTPException(
            502,
            "O Windows não retornou o marcador de resultado da instalação.",
        )

    try:
        payload = json.loads(result_line)
    except json.JSONDecodeError:
        raise HTTPException(502, "O Windows retornou um resultado de instalação inválido.")

    if not isinstance(payload, dict) or not isinstance(payload.get("success"), bool):
        raise HTTPException(502, "O resultado da instalação possui formato inválido.")

    return payload
