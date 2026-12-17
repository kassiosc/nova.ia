import base64
import ctypes
import ctypes.wintypes
import json
import os
import re
import sys
from pathlib import Path


DATA_DIR = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "NOVA-AI"
CONFIG_FILE = DATA_DIR / "secure_config.json"


class DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


def _crypt(data: bytes, decrypt: bool = False) -> bytes:
    if sys.platform != "win32":
        raise RuntimeError("A proteção segura de chaves exige o Windows.")

    buffer = ctypes.create_string_buffer(data)
    source = DATA_BLOB(
        len(data),
        ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte))
    )
    destination = DATA_BLOB()

    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    crypt32.CryptProtectData.argtypes = [
        ctypes.POINTER(DATA_BLOB), ctypes.c_wchar_p,
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.wintypes.DWORD, ctypes.POINTER(DATA_BLOB)
    ]
    crypt32.CryptProtectData.restype = ctypes.wintypes.BOOL

    crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(DATA_BLOB), ctypes.c_void_p,
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.wintypes.DWORD, ctypes.POINTER(DATA_BLOB)
    ]
    crypt32.CryptUnprotectData.restype = ctypes.wintypes.BOOL

    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p

    if decrypt:
        success = crypt32.CryptUnprotectData(
            ctypes.byref(source), None, None, None, None,
            0x01, ctypes.byref(destination)
        )
    else:
        success = crypt32.CryptProtectData(
            ctypes.byref(source), "NOVA AI", None, None, None,
            0x01, ctypes.byref(destination)
        )

    if not success:
        raise ctypes.WinError(ctypes.get_last_error())

    try:
        return ctypes.string_at(destination.pbData, destination.cbData)
    finally:
        kernel32.LocalFree(destination.pbData)


def protect_secret(secret: str) -> str:
    encrypted = _crypt(secret.encode("utf-8"))
    return base64.b64encode(encrypted).decode("ascii")


def unprotect_secret(encrypted: str) -> str:
    raw = base64.b64decode(encrypted, validate=True)
    return _crypt(raw, decrypt=True).decode("utf-8")


def load_settings() -> dict:
    if not CONFIG_FILE.exists():
        return {}

    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        raise RuntimeError("Não foi possível ler as configurações locais.")


def save_settings(data: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    temporary = CONFIG_FILE.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(data, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )
    os.replace(temporary, CONFIG_FILE)


def get_gemini_api_key() -> str:
    data = load_settings()
    encrypted = data.get("gemini_key_encrypted")

    if encrypted:
        return unprotect_secret(encrypted)

    return os.getenv("GEMINI_API_KEY", "").strip()


def get_gemini_model() -> str:
    data = load_settings()
    return data.get("gemini_model") or os.getenv(
        "GEMINI_MODEL", "gemini-3.5-flash-lite"
    )


def get_ollama_model() -> str:
    data = load_settings()
    return data.get("ollama_model") or os.getenv(
        "OLLAMA_MODEL", "qwen2.5:3b"
    )


def update_settings(
    gemini_api_key=None,
    gemini_model=None,
    ollama_model=None,
    clear_gemini_key=False
) -> None:
    data = load_settings()

    if clear_gemini_key:
        data.pop("gemini_key_encrypted", None)

    if gemini_api_key is not None:
        key = gemini_api_key.strip()
        if key:
            data["gemini_key_encrypted"] = protect_secret(key)

    if gemini_model is not None:
        model = gemini_model.strip()
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", model):
            raise ValueError("Identificador de modelo Gemini inválido.")
        data["gemini_model"] = model

    if ollama_model is not None:
        model = ollama_model.strip()
        if not re.fullmatch(r"[A-Za-z0-9._:/-]{1,120}", model):
            raise ValueError("Identificador de modelo Ollama inválido.")
        data["ollama_model"] = model

    save_settings(data)


def has_gemini_key() -> bool:
    return bool(get_gemini_api_key())
