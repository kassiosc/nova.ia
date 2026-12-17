import json
from contextlib import contextmanager
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import main



# Garante o fechamento da conexão SQLite usada na preparação dos testes.
@contextmanager
def sqlite_connection(path):
    connection = sqlite3.connect(path)
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()

class DatabaseTests(unittest.TestCase):
    # Isola cada teste em um banco SQLite temporário.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_dir.name) / "test_nova.db"

        self.database_patch = patch.object(
            main, "DATABASE", self.database_path
        )
        self.database_patch.start()

        self.addCleanup(self.database_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

    # Confirma a criação das tabelas principais.
    def test_creates_main_database_tables(self):
        with main.get_db() as db:
            tables = {
                row["name"]
                for row in db.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                ).fetchall()
            }

        expected = {
            "audit",
            "preferences",
            "conversations",
            "chat_threads",
            "cleanup_snapshots",
        }

        self.assertTrue(expected.issubset(tables))

    # Confirma a criação da tabela de ações e de seu índice.
    def test_initializes_agent_database(self):
        main.initialize_agent_database()

        with main.get_db() as db:
            columns = {
                row["name"]
                for row in db.execute(
                    "PRAGMA table_info(agent_actions)"
                ).fetchall()
            }

            indexes = {
                row["name"]
                for row in db.execute(
                    "PRAGMA index_list(agent_actions)"
                ).fetchall()
            }

        self.assertTrue({
            "profile",
            "action",
            "arguments",
            "status",
            "conversation_id",
            "source_message_id",
            "summary",
        }.issubset(columns))

        self.assertIn(
            "idx_agent_actions_conversation_status",
            indexes,
        )

    # Migra tabelas antigas sem apagar registros existentes.
    def test_migrates_legacy_audit_and_conversations(self):
        with sqlite_connection(self.database_path) as db:
            db.execute("""
                CREATE TABLE audit (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    action TEXT NOT NULL,
                    details TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)

            db.execute("""
                INSERT INTO audit (action, details, created_at)
                VALUES ('teste', 'registro antigo', '2026-01-01')
            """)

            db.execute("""
                CREATE TABLE conversations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    profile TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)

            db.execute("""
                INSERT INTO conversations
                    (profile, role, content, created_at)
                VALUES
                    ('principal', 'user', 'Mensagem antiga', '2026-01-01'),
                    ('principal', 'assistant', 'Resposta antiga', '2026-01-01')
            """)

        with main.get_db() as db:
            audit_columns = {
                row["name"]
                for row in db.execute("PRAGMA table_info(audit)")
            }

            conversation_columns = {
                row["name"]
                for row in db.execute("PRAGMA table_info(conversations)")
            }

            audit_row = db.execute(
                "SELECT * FROM audit WHERE action = 'teste'"
            ).fetchone()

            messages = db.execute(
                "SELECT * FROM conversations ORDER BY id"
            ).fetchall()

            threads = db.execute(
                "SELECT * FROM chat_threads"
            ).fetchall()

        self.assertIn("profile", audit_columns)
        self.assertEqual(audit_row["profile"], "principal")

        self.assertTrue({
            "thread_id",
            "image_data",
            "image_mime_type",
            "video_id",
            "video_name",
            "video_mime_type",
        }.issubset(conversation_columns))

        self.assertEqual(len(messages), 2)
        self.assertTrue(all(row["thread_id"] is not None for row in messages))
        self.assertEqual(len(threads), 1)
        self.assertEqual(threads[0]["title"], "Mensagem antiga")

    # Agrupa mensagens antigas de perfis diferentes em conversas separadas.
    def test_migrates_legacy_messages_by_profile(self):
        with sqlite_connection(self.database_path) as db:
            db.execute("""
                CREATE TABLE conversations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    profile TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)

            db.executemany(
                """
                INSERT INTO conversations
                    (profile, role, content, created_at)
                VALUES (?, ?, ?, ?)
                """,
                [
                    ("principal", "user", "Conversa principal", "2026-01-01"),
                    ("outro", "user", "Conversa secundária", "2026-01-01"),
                ],
            )

        with main.get_db() as db:
            messages = db.execute(
                "SELECT profile, thread_id FROM conversations"
            ).fetchall()

            threads = db.execute(
                "SELECT profile FROM chat_threads"
            ).fetchall()

        self.assertEqual(len(threads), 2)
        self.assertTrue(all(row["thread_id"] is not None for row in messages))
        self.assertEqual(
            {row["profile"] for row in threads},
            {"principal", "outro"},
        )

    # Finaliza uma limpeza interrompida e seu snapshot correspondente.
    def test_recovers_interrupted_cleanup(self):
        main.initialize_agent_database()

        with main.get_db() as db:
            db.execute(
                """
                INSERT INTO cleanup_snapshots
                    (snapshot_id, profile, files_json, total_files,
                     total_size_bytes, created_at, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "snapshot-teste",
                    "principal",
                    "[]",
                    0,
                    0,
                    main.now(),
                    "executing",
                ),
            )

            db.execute(
                """
                INSERT INTO agent_actions
                    (profile, action, arguments, status, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    "principal",
                    "cleanup_temp_files",
                    json.dumps({"snapshot_id": "snapshot-teste"}),
                    "executing",
                    main.now(),
                ),
            )

        main.initialize_agent_database()

        with main.get_db() as db:
            action = db.execute(
                "SELECT * FROM agent_actions"
            ).fetchone()

            snapshot = db.execute(
                "SELECT * FROM cleanup_snapshots"
            ).fetchone()

        self.assertEqual(action["status"], "failed")
        self.assertEqual(snapshot["status"], "failed")
        self.assertIsNotNone(action["completed_at"])

    # Finaliza snapshots órfãos que permaneceram em execução.
    def test_recovers_orphan_snapshots(self):
        main.initialize_agent_database()

        with main.get_db() as db:
            db.execute(
                """
                INSERT INTO cleanup_snapshots
                    (snapshot_id, profile, files_json, total_files,
                     total_size_bytes, created_at, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "snapshot-orphan",
                    "principal",
                    "[]",
                    0,
                    0,
                    main.now(),
                    "executing",
                ),
            )

        main.initialize_agent_database()

        with main.get_db() as db:
            snapshot = db.execute(
                "SELECT status FROM cleanup_snapshots WHERE snapshot_id = ?",
                ("snapshot-orphan",),
            ).fetchone()

        self.assertEqual(snapshot["status"], "failed")

    # Trata argumentos inconsistentes sem bloquear a inicialização.
    def test_recovers_cleanup_with_invalid_arguments(self):
        main.initialize_agent_database()

        with main.get_db() as db:
            db.execute(
                """
                INSERT INTO agent_actions
                    (profile, action, arguments, status, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    "principal",
                    "cleanup_temp_files",
                    "{json-invalido",
                    "executing",
                    main.now(),
                ),
            )

        main.initialize_agent_database()

        with main.get_db() as db:
            action = db.execute(
                "SELECT * FROM agent_actions"
            ).fetchone()

        self.assertEqual(action["status"], "failed")
        self.assertIn("argumentos inconsistentes", action["result"])
        self.assertIsNotNone(action["completed_at"])


if __name__ == "__main__":
    unittest.main()
