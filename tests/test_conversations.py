import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import main


class ConversationTests(unittest.TestCase):
    # Isola as conversas de cada teste em um banco temporário.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "conversations.db"
        self.database_patch = patch.object(main, "DATABASE", self.database_path)
        self.database_patch.start()
        self.addCleanup(self.database_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

        with main.get_db():
            pass

    def create_thread(self, profile="principal", title="Teste"):
        result = main.create_conversation(
            main.ConversationCreate(title=title),
            profile=profile,
        )
        return result["id"]

    def test_save_message_creates_conversation(self):
        message_id = main.save_conversation(
            "principal", "user", "Olá NOVA"
        )

        with main.get_db() as db:
            message = db.execute(
                "SELECT * FROM conversations WHERE id = ?", (message_id,)
            ).fetchone()
            thread = db.execute(
                "SELECT * FROM chat_threads WHERE id = ?",
                (message["thread_id"],),
            ).fetchone()

        self.assertIsNotNone(message)
        self.assertIsNotNone(thread)
        self.assertEqual(message["content"], "Olá NOVA")
        self.assertEqual(thread["profile"], "principal")

    def test_save_message_in_existing_conversation(self):
        conversation_id = self.create_thread()
        first = main.save_conversation(
            "principal", "user", "Primeira mensagem", conversation_id
        )
        second = main.save_conversation(
            "principal", "assistant", "Resposta", conversation_id
        )

        messages = main.get_conversation(
            conversation_id, profile="principal"
        )["items"]

        self.assertNotEqual(first, second)
        self.assertEqual(len(messages), 2)
        self.assertEqual(messages[1]["content"], "Resposta")

    def test_save_message_preserves_image_and_video_metadata(self):
        conversation_id = self.create_thread()

        message_id = main.save_conversation(
            "principal",
            "user",
            "Analise este anexo",
            conversation_id,
            image_data="base64-image",
            image_mime_type="image/png",
            video_id="video-123",
            video_name="teste.mp4",
            video_mime_type="video/mp4",
        )

        with main.get_db() as db:
            message = db.execute(
                "SELECT * FROM conversations WHERE id = ?", (message_id,)
            ).fetchone()

        self.assertEqual(message["image_data"], "base64-image")
        self.assertEqual(message["image_mime_type"], "image/png")
        self.assertEqual(message["video_id"], "video-123")
        self.assertEqual(message["video_name"], "teste.mp4")
        self.assertEqual(message["video_mime_type"], "video/mp4")

    def test_validate_conversation_accepts_none(self):
        self.assertIsNone(main.validate_conversation("principal", None))

    def test_validate_conversation_rejects_another_profile(self):
        conversation_id = self.create_thread(profile="principal")

        with self.assertRaises(HTTPException) as context:
            main.validate_conversation("secundario", conversation_id)

        self.assertEqual(context.exception.status_code, 404)

    def test_history_is_isolated_by_profile(self):
        main.save_conversation("principal", "user", "Mensagem principal")
        main.save_conversation("secundario", "user", "Mensagem secundária")

        principal = main.history(profile="principal")["items"]
        secondary = main.history(profile="secundario")["items"]

        self.assertEqual(len(principal), 1)
        self.assertEqual(len(secondary), 1)
        self.assertEqual(principal[0]["content"], "Mensagem principal")
        self.assertEqual(secondary[0]["content"], "Mensagem secundária")

    def test_lists_conversations_with_message_count(self):
        conversation_id = self.create_thread(title="Contagem")
        main.save_conversation(
            "principal", "user", "Uma", conversation_id
        )
        main.save_conversation(
            "principal", "assistant", "Duas", conversation_id
        )

        result = main.list_conversations(profile="principal")

        self.assertEqual(len(result["items"]), 1)
        self.assertEqual(result["items"][0]["title"], "Contagem")
        self.assertEqual(result["items"][0]["message_count"], 2)

    def test_get_conversation_rejects_another_profile(self):
        conversation_id = self.create_thread(profile="principal")

        with self.assertRaises(HTTPException) as context:
            main.get_conversation(conversation_id, profile="secundario")

        self.assertEqual(context.exception.status_code, 404)

    def test_renames_conversation(self):
        conversation_id = self.create_thread()

        result = main.rename_conversation(
            conversation_id,
            main.ConversationRename(title="  Novo título  "),
            profile="principal",
        )

        self.assertTrue(result["success"])
        self.assertEqual(result["title"], "Novo título")

        listed = main.list_conversations(profile="principal")["items"]
        self.assertEqual(listed[0]["title"], "Novo título")

    def test_rename_missing_conversation_returns_404(self):
        with self.assertRaises(HTTPException) as context:
            main.rename_conversation(
                9999,
                main.ConversationRename(title="Inexistente"),
                profile="principal",
            )

        self.assertEqual(context.exception.status_code, 404)

    def test_delete_conversation_removes_messages_and_thread(self):
        conversation_id = self.create_thread()
        main.save_conversation(
            "principal", "user", "Mensagem para apagar", conversation_id
        )

        result = main.delete_conversation(
            conversation_id, profile="principal"
        )

        self.assertTrue(result["success"])
        self.assertEqual(main.list_conversations(profile="principal")["items"], [])

        with main.get_db() as db:
            count = db.execute(
                "SELECT COUNT(*) FROM conversations WHERE thread_id = ?",
                (conversation_id,),
            ).fetchone()[0]

        self.assertEqual(count, 0)

    def test_cannot_delete_another_profiles_conversation(self):
        conversation_id = self.create_thread(profile="principal")
        main.save_conversation(
            "principal", "user", "Mensagem protegida", conversation_id
        )

        with self.assertRaises(HTTPException) as context:
            main.delete_conversation(
                conversation_id, profile="secundario"
            )

        self.assertEqual(context.exception.status_code, 404)
        self.assertEqual(
            len(main.get_conversation(
                conversation_id, profile="principal"
            )["items"]),
            1,
        )


if __name__ == "__main__":
    unittest.main()
