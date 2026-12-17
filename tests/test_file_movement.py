import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import tools


class FileMovementTests(unittest.TestCase):
    # Mantém operações restritas a uma pasta temporária.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.workspace = Path(self.temp_dir.name) / "workspace"
        self.workspace.mkdir()

        def resolve_path(path):
            return (self.workspace / path).resolve()

        self.path_patch = patch.object(
            tools, "authorized_path", side_effect=resolve_path
        )
        self.path_patch.start()
        self.addCleanup(self.path_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

        self.roots_patch = patch.object(
            tools, "authorized_roots", return_value=[self.workspace.resolve()]
        )
        self.roots_patch.start()
        self.addCleanup(self.roots_patch.stop)

    def test_move_file_successfully(self):
        source = self.workspace / "origem.txt"
        source.write_text("Conteúdo", encoding="utf-8")

        result = tools.move_file("origem.txt", "destino.txt")

        self.assertTrue(result["success"])
        self.assertFalse(source.exists())
        self.assertEqual(
            (self.workspace / "destino.txt").read_text(encoding="utf-8"),
            "Conteúdo",
        )

    def test_move_file_into_existing_directory(self):
        source = self.workspace / "origem.txt"
        source.write_text("Conteúdo", encoding="utf-8")
        (self.workspace / "destino").mkdir()

        result = tools.move_file("origem.txt", "destino")

        self.assertTrue(result["success"])
        self.assertTrue((self.workspace / "destino" / "origem.txt").is_file())

    def test_move_file_rejects_missing_source(self):
        with self.assertRaises(HTTPException) as context:
            tools.move_file("inexistente.txt", "destino.txt")

        self.assertEqual(context.exception.status_code, 404)

    def test_move_file_rejects_existing_destination(self):
        (self.workspace / "origem.txt").write_text("A", encoding="utf-8")
        (self.workspace / "destino.txt").write_text("B", encoding="utf-8")

        with self.assertRaises(HTTPException) as context:
            tools.move_file("origem.txt", "destino.txt")

        self.assertEqual(context.exception.status_code, 409)

    def test_move_file_rejects_moving_folder_into_itself(self):
        (self.workspace / "pasta").mkdir()

        with self.assertRaises(HTTPException) as context:
            tools.move_file("pasta", "pasta/subpasta")

        self.assertEqual(context.exception.status_code, 400)

    def test_move_file_preserves_folder_contents(self):
        source = self.workspace / "origem"
        source.mkdir()
        (source / "arquivo.txt").write_text("Dados", encoding="utf-8")

        tools.move_file("origem", "destino")

        self.assertEqual(
            (self.workspace / "destino" / "arquivo.txt").read_text(
                encoding="utf-8"
            ),
            "Dados",
        )

    def test_delete_file_sends_item_to_trash(self):
        target = self.workspace / "excluir.txt"
        target.write_text("Teste", encoding="utf-8")

        with patch.object(tools, "send2trash") as trash:
            result = tools.delete_file("excluir.txt")

        self.assertTrue(result["success"])
        trash.assert_called_once_with(str(target))
        self.assertTrue(target.exists())

    def test_delete_file_rejects_missing_item(self):
        with patch.object(tools, "send2trash") as trash:
            with self.assertRaises(HTTPException) as context:
                tools.delete_file("inexistente.txt")

        self.assertEqual(context.exception.status_code, 404)
        trash.assert_not_called()

    def test_delete_file_protects_workspace_root(self):
        with patch.object(tools, "send2trash") as trash:
            with self.assertRaises(HTTPException) as context:
                tools.delete_file(".")

        self.assertEqual(context.exception.status_code, 403)
        trash.assert_not_called()

    def test_delete_file_protects_authorized_folder_root(self):
        authorized = self.workspace / "autorizada"
        authorized.mkdir()

        with patch.object(
            tools, "authorized_roots",
            return_value=[self.workspace.resolve(), authorized.resolve()],
        ):
            with patch.object(tools, "send2trash") as trash:
                with self.assertRaises(HTTPException) as context:
                    tools.delete_file("autorizada")

        self.assertEqual(context.exception.status_code, 403)
        trash.assert_not_called()


if __name__ == "__main__":
    unittest.main()
