import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import tools


class FileToolsTests(unittest.TestCase):
    # Isola as operações em um diretório temporário.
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

    def test_create_and_read_text_file(self):
        result = tools.create_file("teste.txt", "Conteúdo de teste")

        self.assertTrue(result["success"])
        self.assertEqual(
            tools.read_file("teste.txt")["content"],
            "Conteúdo de teste",
        )

    def test_create_file_creates_parent_directories(self):
        tools.create_file("documentos/teste.txt", "Conteúdo")

        self.assertTrue(
            (self.workspace / "documentos" / "teste.txt").is_file()
        )

    def test_create_file_rejects_existing_file(self):
        (self.workspace / "existente.txt").write_text(
            "Original", encoding="utf-8"
        )

        with self.assertRaises(HTTPException) as context:
            tools.create_file("existente.txt", "Novo")

        self.assertEqual(context.exception.status_code, 409)

    def test_create_file_rejects_unsupported_extension(self):
        with self.assertRaises(HTTPException) as context:
            tools.create_file("teste.exe", "Conteúdo")

        self.assertEqual(context.exception.status_code, 415)

    def test_create_file_rejects_oversized_content(self):
        with patch.object(tools, "MAX_READ_SIZE", 5):
            with self.assertRaises(HTTPException) as context:
                tools.create_file("grande.txt", "conteúdo maior")

        self.assertEqual(context.exception.status_code, 413)

    def test_create_file_rejects_non_string_content(self):
        with self.assertRaises(HTTPException) as context:
            tools.create_file("teste.txt", None)

        self.assertEqual(context.exception.status_code, 413)

    def test_create_and_read_docx(self):
        tools.create_file("teste.docx", "Primeiro parágrafo\nSegundo parágrafo")

        result = tools.read_file("teste.docx")

        self.assertIn("Primeiro parágrafo", result["content"])
        self.assertIn("Segundo parágrafo", result["content"])

    def test_create_and_read_pdf(self):
        tools.create_file("teste.pdf", "Documento PDF de teste")

        result = tools.read_file("teste.pdf")

        self.assertIn("Documento PDF de teste", result["content"])

    def test_create_and_read_xlsx(self):
        content = json.dumps({
            "sheets": [{
                "name": "Dados",
                "rows": [
                    ["Nome", "Idade"],
                    ["Pessoa", 20],
                ],
            }],
        })

        tools.create_file("teste.xlsx", content)
        result = tools.read_file("teste.xlsx")

        self.assertIn("Planilha: Dados", result["content"])
        self.assertIn("Pessoa", result["content"])
        self.assertIn("20", result["content"])

    def test_create_xlsx_rejects_invalid_json(self):
        with self.assertRaises(HTTPException) as context:
            tools.create_file("invalido.xlsx", "não é JSON")

        self.assertEqual(context.exception.status_code, 400)

    def test_read_file_rejects_missing_file(self):
        with self.assertRaises(HTTPException) as context:
            tools.read_file("inexistente.txt")

        self.assertEqual(context.exception.status_code, 404)

    def test_read_file_rejects_unsupported_extension(self):
        (self.workspace / "teste.exe").write_text(
            "Conteúdo", encoding="utf-8"
        )

        with self.assertRaises(HTTPException) as context:
            tools.read_file("teste.exe")

        self.assertEqual(context.exception.status_code, 415)

    def test_read_file_rejects_oversized_file(self):
        (self.workspace / "grande.txt").write_text(
            "conteúdo maior", encoding="utf-8"
        )

        with patch.object(tools, "MAX_READ_SIZE", 5):
            with self.assertRaises(HTTPException) as context:
                tools.read_file("grande.txt")

        self.assertEqual(context.exception.status_code, 413)

    def test_read_file_rejects_invalid_utf8(self):
        (self.workspace / "invalido.txt").write_bytes(b"\xff\xfe")

        with self.assertRaises(HTTPException) as context:
            tools.read_file("invalido.txt")

        self.assertEqual(context.exception.status_code, 415)

    def test_edit_file_with_correct_hash(self):
        target = self.workspace / "editar.txt"
        target.write_text("Original", encoding="utf-8")
        original_hash = hashlib.sha256(target.read_bytes()).hexdigest()

        result = tools.edit_file(
            "editar.txt",
            "Conteúdo atualizado",
            expected_hash=original_hash,
        )

        self.assertTrue(result["success"])
        self.assertEqual(
            target.read_text(encoding="utf-8"),
            "Conteúdo atualizado",
        )

    def test_edit_file_rejects_incorrect_hash(self):
        target = self.workspace / "editar.txt"
        target.write_text("Original", encoding="utf-8")

        with self.assertRaises(HTTPException) as context:
            tools.edit_file(
                "editar.txt",
                "Novo conteúdo",
                expected_hash="hash-incorreto",
            )

        self.assertEqual(context.exception.status_code, 409)
        self.assertEqual(
            target.read_text(encoding="utf-8"),
            "Original",
        )

    def test_edit_file_requires_expected_hash(self):
        target = self.workspace / "editar.txt"
        target.write_text("Original", encoding="utf-8")

        with self.assertRaises(HTTPException) as context:
            tools.edit_file("editar.txt", "Novo conteúdo")

        self.assertEqual(context.exception.status_code, 409)

    def test_edit_file_rejects_unsupported_extension(self):
        (self.workspace / "arquivo.pdf").write_text(
            "Conteúdo", encoding="utf-8"
        )

        with self.assertRaises(HTTPException) as context:
            tools.edit_file("arquivo.pdf", "Alteração")

        self.assertEqual(context.exception.status_code, 415)

    def test_edit_file_rejects_missing_file(self):
        with self.assertRaises(HTTPException) as context:
            tools.edit_file("inexistente.txt", "Conteúdo")

        self.assertEqual(context.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
