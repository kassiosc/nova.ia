import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from backend import permissions


class PermissionsTests(unittest.TestCase):
    # Usa diretórios temporários para não alterar as permissões reais.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.workspace = self.root / "workspace"
        self.external = self.root / "external"
        self.permissions_file = self.root / "authorized_folders.json"

        self.workspace.mkdir()
        self.external.mkdir()

        self.workspace_patch = patch.object(
            permissions, "WORKSPACE", self.workspace
        )
        self.file_patch = patch.object(
            permissions, "PERMISSIONS_FILE", self.permissions_file
        )

        self.workspace_patch.start()
        self.file_patch.start()

        self.addCleanup(self.workspace_patch.stop)
        self.addCleanup(self.file_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

    # Confirma que o workspace é sempre uma raiz autorizada.
    def test_workspace_is_always_authorized(self):
        roots = permissions.authorized_roots()
        self.assertIn(self.workspace.resolve(), roots)

    # Autoriza uma pasta existente e registra sua localização.
    def test_grants_existing_folder(self):
        result = permissions.grant_folder(str(self.external))

        self.assertEqual(result, str(self.external.resolve()))
        self.assertIn(
            str(self.external.resolve()),
            permissions._load_grants()
        )

    # Evita registrar a mesma pasta duas vezes.
    def test_does_not_duplicate_granted_folder(self):
        permissions.grant_folder(str(self.external))
        permissions.grant_folder(str(self.external))

        self.assertEqual(len(permissions._load_grants()), 1)

    # Não registra novamente uma pasta que já está dentro do workspace.
    def test_workspace_subfolder_needs_no_grant(self):
        subfolder = self.workspace / "subfolder"
        subfolder.mkdir()

        permissions.grant_folder(str(subfolder))

        self.assertFalse(self.permissions_file.exists())

    # Rejeita caminhos vazios e com caractere nulo.
    def test_rejects_invalid_folder_path(self):
        for value in ("", "\x00"):
            with self.subTest(value=repr(value)):
                with self.assertRaises(ValueError):
                    permissions.grant_folder(value)

    # Rejeita caminhos inexistentes e arquivos que não são pastas.
    def test_rejects_nonexistent_folder_and_file(self):
        file_path = self.root / "document.txt"
        file_path.write_text("teste", encoding="utf-8")

        for value in (self.root / "missing", file_path):
            with self.subTest(value=str(value)):
                with self.assertRaises(ValueError):
                    permissions.grant_folder(str(value))

    # Impede que uma unidade inteira seja autorizada.
    def test_rejects_drive_root(self):
        drive_root = Path(Path.cwd().anchor)

        with self.assertRaises(ValueError):
            permissions.grant_folder(str(drive_root))

    # Revoga uma pasta previamente autorizada.
    def test_revokes_granted_folder(self):
        permissions.grant_folder(str(self.external))

        result = permissions.revoke_folder(str(self.external))

        self.assertTrue(result["success"])
        self.assertEqual(permissions._load_grants(), [])

    # Impede a revogação do workspace principal.
    def test_cannot_revoke_workspace(self):
        with self.assertRaises(ValueError):
            permissions.revoke_folder(str(self.workspace))

    # Permite acesso a caminhos dentro do workspace.
    def test_authorizes_workspace_relative_path(self):
        target = self.workspace / "document.txt"
        result = permissions.authorized_path("document.txt")

        self.assertEqual(result, target.resolve())

    # Permite acesso a caminhos dentro de uma pasta autorizada.
    def test_authorizes_granted_folder_path(self):
        permissions.grant_folder(str(self.external))
        target = self.external / "document.txt"

        result = permissions.authorized_path(str(target))

        self.assertEqual(result, target.resolve())

    # Bloqueia caminhos externos que não foram autorizados.
    def test_blocks_unauthorized_external_path(self):
        target = self.external / "document.txt"

        with self.assertRaises(HTTPException) as context:
            permissions.authorized_path(str(target))

        self.assertEqual(context.exception.status_code, 403)

    # Rejeita caminhos vazios, inválidos ou com tentativa de traversal.
    def test_rejects_invalid_authorized_path(self):
        invalid_paths = ("", "   ", "\x00", "../outside")

        for value in invalid_paths:
            with self.subTest(value=repr(value)):
                with self.assertRaises(HTTPException):
                    permissions.authorized_path(value)

    # Trata arquivo de permissões ausente ou JSON inválido com segurança.
    def test_handles_missing_and_corrupted_permissions_file(self):
        self.assertEqual(permissions._load_grants(), [])

        self.permissions_file.write_text(
            "{json-invalido",
            encoding="utf-8"
        )

        self.assertEqual(permissions._load_grants(), [])

    # Ignora pastas autorizadas que deixaram de existir.
    def test_ignores_missing_granted_folder(self):
        self.permissions_file.write_text(
            json.dumps([str(self.external / "missing")]),
            encoding="utf-8"
        )

        self.assertEqual(
            permissions.authorized_roots(),
            [self.workspace.resolve()]
        )


if __name__ == "__main__":
    unittest.main()
