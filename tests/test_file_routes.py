import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import main


class FileRouteTests(unittest.TestCase):
    # Usa um workspace isolado para não alterar arquivos reais.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.workspace = Path(self.temp_dir.name) / "workspace"
        self.workspace.mkdir()

        self.workspace_patch = patch.object(main, "WORKSPACE", self.workspace)
        self.workspace_patch.start()
        self.addCleanup(self.workspace_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

    def test_safe_path_accepts_subfolder(self):
        result = main.safe_path("documentos")

        self.assertEqual(result, self.workspace / "documentos")

    def test_safe_path_rejects_empty_path(self):
        with self.assertRaises(HTTPException) as context:
            main.safe_path("")

        self.assertEqual(context.exception.status_code, 400)

    def test_safe_path_rejects_null_byte(self):
        with self.assertRaises(HTTPException) as context:
            main.safe_path("pasta\x00arquivo")

        self.assertEqual(context.exception.status_code, 400)

    def test_safe_path_rejects_parent_traversal(self):
        with self.assertRaises(HTTPException) as context:
            main.safe_path("../fora")

        self.assertEqual(context.exception.status_code, 403)

    def test_safe_path_rejects_absolute_path_outside_workspace(self):
        outside = Path(self.temp_dir.name) / "fora"

        with self.assertRaises(HTTPException) as context:
            main.safe_path(str(outside))

        self.assertEqual(context.exception.status_code, 403)

    def test_safe_path_rejects_workspace_root(self):
        with self.assertRaises(HTTPException) as context:
            main.safe_path(".")

        self.assertEqual(context.exception.status_code, 403)

    def test_create_folder_successfully(self):
        result = main.create_folder(
            main.FolderRequest(name="  documentos  "),
            profile="principal",
        )

        self.assertTrue(result["success"])
        self.assertTrue((self.workspace / "documentos").is_dir())

    def test_create_folder_rejects_invalid_names(self):
        invalid_names = [
            ".",
            "..",
            "pasta/teste",
            "pasta\\teste",
            "arquivo:teste",
            "pasta*",
            "pasta?",
        ]

        for name in invalid_names:
            with self.subTest(name=name):
                with self.assertRaises(HTTPException) as context:
                    main.create_folder(
                        main.FolderRequest(name=name),
                        profile="principal",
                    )

                self.assertEqual(context.exception.status_code, 400)

    def test_create_folder_rejects_existing_directory(self):
        (self.workspace / "existente").mkdir()

        with self.assertRaises(HTTPException) as context:
            main.create_folder(
                main.FolderRequest(name="existente"),
                profile="principal",
            )

        self.assertEqual(context.exception.status_code, 409)

    def test_create_folder_rejects_existing_file(self):
        (self.workspace / "arquivo.txt").write_text(
            "conteúdo de teste", encoding="utf-8"
        )

        with self.assertRaises(HTTPException) as context:
            main.create_folder(
                main.FolderRequest(name="arquivo.txt"),
                profile="principal",
            )

        self.assertEqual(context.exception.status_code, 409)

    def test_create_folder_does_not_create_outside_workspace(self):
        outside = Path(self.temp_dir.name) / "fora"

        with self.assertRaises(HTTPException):
            main.create_folder(
                main.FolderRequest(name="../fora"),
                profile="principal",
            )

        self.assertFalse(outside.exists())

    def test_list_files_uses_requested_path(self):
        expected = {
            "path": "documentos",
            "items": [{"name": "teste.txt"}],
        }

        with patch.object(
            main, "execute_action", return_value=expected
        ) as execute:
            result = main.list_files(
                path="documentos",
                profile="principal",
            )

        execute.assert_called_once_with(
            "list_files", {"path": "documentos"}
        )
        self.assertEqual(result["current_path"], "documentos")
        self.assertEqual(result["items"], expected["items"])


if __name__ == "__main__":
    unittest.main()
