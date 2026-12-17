import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import main


class MemoryTests(unittest.TestCase):
    # Isola os dados de cada teste em um banco temporário.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "memories.db"
        self.database_patch = patch.object(main, "DATABASE", self.database_path)
        self.database_patch.start()
        self.addCleanup(self.database_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

        with main.get_db():
            pass

    def test_saves_memory_with_trimmed_fields(self):
        result = main.save_memory(
            main.MemoryRequest(category="  Preferência  ", content="  Texto salvo  "),
            profile="principal",
        )

        memories = main.list_memories(profile="principal")["items"]

        self.assertTrue(result["success"])
        self.assertEqual(len(memories), 1)
        self.assertEqual(memories[0]["category"], "Preferência")
        self.assertEqual(memories[0]["content"], "Texto salvo")

    def test_lists_memories_by_profile(self):
        main.save_memory(
            main.MemoryRequest(category="A", content="Memória A"),
            profile="principal",
        )
        main.save_memory(
            main.MemoryRequest(category="B", content="Memória B"),
            profile="secundario",
        )

        principal = main.list_memories(profile="principal")["items"]
        secondary = main.list_memories(profile="secundario")["items"]

        self.assertEqual(len(principal), 1)
        self.assertEqual(len(secondary), 1)
        self.assertEqual(principal[0]["content"], "Memória A")
        self.assertEqual(secondary[0]["content"], "Memória B")

    def test_deletes_memory(self):
        saved = main.save_memory(
            main.MemoryRequest(category="Teste", content="Apagar"),
            profile="principal",
        )

        result = main.delete_memory(saved["id"], profile="principal")

        self.assertTrue(result["success"])
        self.assertEqual(main.list_memories(profile="principal")["items"], [])

    def test_cannot_delete_another_profiles_memory(self):
        saved = main.save_memory(
            main.MemoryRequest(category="Teste", content="Protegida"),
            profile="principal",
        )

        with self.assertRaises(HTTPException) as context:
            main.delete_memory(saved["id"], profile="secundario")

        self.assertEqual(context.exception.status_code, 404)
        self.assertEqual(len(main.list_memories(profile="principal")["items"]), 1)

    def test_clear_memories_only_affects_selected_profile(self):
        main.save_memory(
            main.MemoryRequest(category="A", content="Principal"),
            profile="principal",
        )
        main.save_memory(
            main.MemoryRequest(category="B", content="Secundária"),
            profile="secundario",
        )

        result = main.clear_memories(profile="principal")

        self.assertTrue(result["success"])
        self.assertEqual(main.list_memories(profile="principal")["items"], [])
        self.assertEqual(len(main.list_memories(profile="secundario")["items"]), 1)

    def test_memory_context_formats_saved_memories(self):
        main.save_memory(
            main.MemoryRequest(category="Projeto", content="NOVA-AI"),
            profile="principal",
        )
        main.save_memory(
            main.MemoryRequest(category="Linguagem", content="Python"),
            profile="principal",
        )

        context = main.memory_context("principal")

        self.assertIn("- Projeto: NOVA-AI", context)
        self.assertIn("- Linguagem: Python", context)

    def test_memory_context_is_isolated_by_profile(self):
        main.save_memory(
            main.MemoryRequest(category="Teste", content="Conteúdo privado"),
            profile="principal",
        )

        context = main.memory_context("secundario")

        self.assertNotIn("Conteúdo privado", context)
        self.assertIn("não possui memórias", context)

    def test_delete_missing_memory_returns_404(self):
        with self.assertRaises(HTTPException) as context:
            main.delete_memory(9999, profile="principal")

        self.assertEqual(context.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
