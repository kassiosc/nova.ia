import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import main


class ConversationEditTests(unittest.TestCase):
    # Mantém conversas e ações isoladas em cada teste.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "edit.db"
        self.database_patch = patch.object(main, "DATABASE", self.database_path)
        self.database_patch.start()
        self.addCleanup(self.database_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

        with main.get_db():
            pass

        main.initialize_agent_database()

        self.conversation_id = main.create_conversation(
            main.ConversationCreate(title="Edição"),
            profile="principal",
        )["id"]

        self.first_message = main.save_conversation(
            "principal", "user", "Mensagem anterior", self.conversation_id
        )
        main.save_conversation(
            "principal", "assistant", "Resposta anterior", self.conversation_id
        )
        self.target_message = main.save_conversation(
            "principal", "user", "Mensagem original", self.conversation_id
        )
        self.later_message = main.save_conversation(
            "principal", "assistant", "Resposta antiga", self.conversation_id
        )

    # Cria uma ação vinculada à mensagem editada.
    def create_action(self, status, action="create_file", result=None):
        with main.get_db() as db:
            cursor = db.execute(
                """
                INSERT INTO agent_actions
                (profile, action, arguments, status, result, created_at,
                 conversation_id, source_message_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "principal",
                    action,
                    "{}",
                    status,
                    json.dumps(result or {}, ensure_ascii=False),
                    main.now(),
                    self.conversation_id,
                    self.target_message,
                ),
            )
        return cursor.lastrowid

    def test_edits_message_and_regenerates_response(self):
        with patch.object(
            main, "call_provider",
            return_value=("Resposta regenerada", "gemini"),
        ) as provider:
            result = main.edit_conversation_message(
                self.conversation_id,
                main.MessageEditRequest(
                    message_id=self.target_message,
                    content="Mensagem corrigida",
                    provider="hybrid",
                ),
                profile="principal",
            )

        messages = main.get_conversation(
            self.conversation_id, profile="principal"
        )["items"]

        self.assertTrue(result["success"])
        self.assertEqual(result["provider"], "gemini")
        self.assertEqual(messages[0]["content"], "Mensagem anterior")
        self.assertEqual(messages[2]["content"], "Mensagem corrigida")
        self.assertEqual(messages[3]["content"], "Resposta regenerada")
        self.assertEqual(len(messages), 4)
        provider.assert_called_once()

    def test_failed_regeneration_preserves_original_conversation(self):
        self.create_action("pending")

        before = main.get_conversation(
            self.conversation_id, profile="principal"
        )["items"]

        with patch.object(
            main, "call_provider", side_effect=RuntimeError("Falha simulada")
        ):
            with self.assertRaises(HTTPException) as context:
                main.edit_conversation_message(
                    self.conversation_id,
                    main.MessageEditRequest(
                        message_id=self.target_message,
                        content="Nova mensagem",
                    ),
                    profile="principal",
                )

        after = main.get_conversation(
            self.conversation_id, profile="principal"
        )["items"]

        self.assertEqual(context.exception.status_code, 503)
        self.assertEqual(before, after)

        with main.get_db() as db:
            action = db.execute(
                "SELECT status FROM agent_actions"
            ).fetchone()

        self.assertEqual(action["status"], "pending")

    def test_edit_cancels_pending_actions_after_target_message(self):
        action_id = self.create_action("pending")

        with patch.object(
            main, "call_provider",
            return_value=("Resposta nova", "gemini"),
        ):
            main.edit_conversation_message(
                self.conversation_id,
                main.MessageEditRequest(
                    message_id=self.target_message,
                    content="Mensagem atualizada",
                ),
                profile="principal",
            )

        with main.get_db() as db:
            action = db.execute(
                "SELECT status, completed_at FROM agent_actions WHERE id = ?",
                (action_id,),
            ).fetchone()

        self.assertEqual(action["status"], "cancelled")
        self.assertIsNotNone(action["completed_at"])

    def test_edit_preserves_completed_action_in_history(self):
        self.create_action(
            "completed",
            action="create_file",
            result={"path": "arquivo.txt"},
        )

        with patch.object(
            main, "call_provider",
            return_value=("Resposta nova", "gemini"),
        ):
            main.edit_conversation_message(
                self.conversation_id,
                main.MessageEditRequest(
                    message_id=self.target_message,
                    content="Mensagem atualizada",
                ),
                profile="principal",
            )

        messages = main.get_conversation(
            self.conversation_id, profile="principal"
        )["items"]

        preserved = [
            item["content"] for item in messages
            if "Ação já concluída anteriormente" in item["content"]
        ]

        self.assertEqual(len(preserved), 1)
        self.assertIn("arquivo.txt", preserved[0])

        with main.get_db() as db:
            action = db.execute(
                "SELECT status FROM agent_actions"
            ).fetchone()

        self.assertEqual(action["status"], "completed")

    def test_cannot_edit_another_profiles_conversation(self):
        with patch.object(
            main, "call_provider",
            return_value=("Resposta", "gemini"),
        ) as provider:
            with self.assertRaises(HTTPException) as context:
                main.edit_conversation_message(
                    self.conversation_id,
                    main.MessageEditRequest(
                        message_id=self.target_message,
                        content="Tentativa indevida",
                    ),
                    profile="secundario",
                )

        self.assertEqual(context.exception.status_code, 404)
        provider.assert_not_called()

    def test_cannot_edit_assistant_message(self):
        with patch.object(
            main, "call_provider",
            return_value=("Resposta", "gemini"),
        ) as provider:
            with self.assertRaises(HTTPException) as context:
                main.edit_conversation_message(
                    self.conversation_id,
                    main.MessageEditRequest(
                        message_id=self.later_message,
                        content="Tentativa de edição",
                    ),
                    profile="principal",
                )

        self.assertEqual(context.exception.status_code, 404)
        provider.assert_not_called()


if __name__ == "__main__":
    unittest.main()
