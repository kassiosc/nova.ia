import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import main


class DriverUpdateProposalTests(unittest.TestCase):
    update_id = "12345678-1234-1234-1234-123456789abc"

    # Isola cada teste em um banco temporário.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "nova.db"
        self.database_patch = patch.object(main, "DATABASE", self.database_path)
        self.database_patch.start()

        main.initialize_agent_database()

        with main.get_db() as db:
            db.execute(
                """
                INSERT INTO chat_threads
                    (profile, title, created_at, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                ("principal", "Conversa de teste", main.now(), main.now()),
            )
            self.conversation_id = db.execute(
                "SELECT last_insert_rowid()"
            ).fetchone()[0]

    def tearDown(self):
        # Restaura o banco original e remove os arquivos temporários.
        self.database_patch.stop()
        self.temp_dir.cleanup()

    # Confirma que a rota cria uma proposta pendente sem instalar o driver.
    def test_creates_pending_proposal(self):
        search_result = {
            "success": True,
            "updates": [
                {
                    "update_id": self.update_id,
                    "revision": 2,
                    "title": "Driver de teste",
                }
            ],
        }

        with patch.object(
            main.agent_tools,
            "search_driver_updates",
            return_value=search_result,
        ):
            response = main.propose_driver_update(
                main.DriverUpdateProposalRequest(
                    conversation_id=self.conversation_id,
                    update_id=self.update_id,
                    revision=2,
                ),
                profile="principal",
            )

        proposal = response["proposal"]
        self.assertTrue(response["success"])
        self.assertEqual(proposal["action"], "install_driver_update")
        self.assertEqual(proposal["status"], "pending")
        self.assertEqual(proposal["arguments"]["update_id"], self.update_id)
        self.assertEqual(proposal["arguments"]["revision"], 2)
        self.assertIsInstance(proposal["arguments"]["search_action_id"], int)

        with main.get_db() as db:
            rows = db.execute(
                """
                SELECT action, status, profile, conversation_id
                FROM agent_actions
                ORDER BY id
                """
            ).fetchall()

        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["action"], "search_driver_updates")
        self.assertEqual(rows[0]["status"], "completed")
        self.assertEqual(rows[1]["action"], "install_driver_update")
        self.assertEqual(rows[1]["status"], "pending")
        self.assertTrue(all(row["profile"] == "principal" for row in rows))
        self.assertTrue(
            all(row["conversation_id"] == self.conversation_id for row in rows)
        )

    # Impede que uma conversa pertencente a outro perfil seja utilizada.
    def test_rejects_conversation_from_another_profile(self):
        with main.get_db() as db:
            db.execute(
                """
                INSERT INTO chat_threads
                    (profile, title, created_at, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                ("outro", "Outra conversa", main.now(), main.now()),
            )
            other_conversation_id = db.execute(
                "SELECT last_insert_rowid()"
            ).fetchone()[0]

        with patch.object(main.agent_tools, "search_driver_updates") as search_mock:
            with self.assertRaises(HTTPException) as error:
                main.propose_driver_update(
                    main.DriverUpdateProposalRequest(
                        conversation_id=other_conversation_id,
                        update_id=self.update_id,
                        revision=2,
                    ),
                    profile="principal",
                )

        self.assertEqual(error.exception.status_code, 404)
        search_mock.assert_not_called()

    # Rejeita atualizações que não correspondem à pesquisa atual.
    def test_rejects_unavailable_update_revision(self):
        search_result = {
            "success": True,
            "updates": [
                {
                    "update_id": self.update_id,
                    "revision": 3,
                    "title": "Driver de teste",
                }
            ],
        }

        with patch.object(
            main.agent_tools,
            "search_driver_updates",
            return_value=search_result,
        ):
            with self.assertRaises(HTTPException) as error:
                main.propose_driver_update(
                    main.DriverUpdateProposalRequest(
                        conversation_id=self.conversation_id,
                        update_id=self.update_id,
                        revision=2,
                    ),
                    profile="principal",
                )

        self.assertEqual(error.exception.status_code, 409)

        with main.get_db() as db:
            count = db.execute(
                "SELECT COUNT(*) FROM agent_actions"
            ).fetchone()[0]

        self.assertEqual(count, 0)


if __name__ == "__main__":
    unittest.main()
