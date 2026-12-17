import base64
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import user_config


class UserConfigTests(unittest.TestCase):
    # Isola os arquivos de configuração em uma pasta temporária.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.temp_dir.name)
        self.config_file = self.data_dir / "secure_config.json"

        self.data_patch = patch.object(
            user_config, "DATA_DIR", self.data_dir
        )
        self.file_patch = patch.object(
            user_config, "CONFIG_FILE", self.config_file
        )

        self.data_patch.start()
        self.file_patch.start()

        self.addCleanup(self.data_patch.stop)
        self.addCleanup(self.file_patch.stop)
        self.addCleanup(self.temp_dir.cleanup)

    # Confirma que configurações ausentes resultam em um dicionário vazio.
    def test_loads_missing_settings(self):
        self.assertEqual(user_config.load_settings(), {})

    # Salva e recupera configurações sem alterar o conteúdo.
    def test_saves_and_loads_settings(self):
        settings = {
            "gemini_model": "gemini-3.5-flash-lite",
            "ollama_model": "qwen2.5:3b",
        }

        user_config.save_settings(settings)

        self.assertEqual(user_config.load_settings(), settings)
        self.assertTrue(self.config_file.exists())

    # Trata arquivos de configuração que não contêm um objeto JSON.
    def test_rejects_invalid_settings_file(self):
        self.config_file.write_text(
            "json-invalido",
            encoding="utf-8"
        )

        with self.assertRaises(RuntimeError):
            user_config.load_settings()

    # Ignora estruturas JSON válidas que não sejam dicionários.
    def test_ignores_non_dictionary_settings(self):
        self.config_file.write_text(
            json.dumps(["valor"]),
            encoding="utf-8"
        )

        self.assertEqual(user_config.load_settings(), {})

    # Usa a variável de ambiente quando não há chave salva.
    def test_gets_api_key_from_environment(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": "chave-teste"}):
            self.assertEqual(
                user_config.get_gemini_api_key(),
                "chave-teste"
            )

    # Retorna os modelos padrão quando não há configuração salva.
    def test_returns_default_models(self):
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(
                user_config.get_gemini_model(),
                "gemini-3.5-flash-lite"
            )
            self.assertEqual(
                user_config.get_ollama_model(),
                "qwen2.5:3b"
            )

    # Prioriza os modelos salvos em relação às variáveis de ambiente.
    def test_saved_models_take_priority(self):
        user_config.save_settings({
            "gemini_model": "gemini-modelo-teste",
            "ollama_model": "qwen2.5:7b",
        })

        with patch.dict(
            "os.environ",
            {
                "GEMINI_MODEL": "outro-gemini",
                "OLLAMA_MODEL": "outro-ollama",
            }
        ):
            self.assertEqual(
                user_config.get_gemini_model(),
                "gemini-modelo-teste"
            )
            self.assertEqual(
                user_config.get_ollama_model(),
                "qwen2.5:7b"
            )

    # Simula a criptografia para testar o armazenamento da chave.
    def test_protects_and_stores_api_key(self):
        with patch.object(
            user_config, "protect_secret", return_value="chave-criptografada"
        ) as protect_mock:
            user_config.update_settings(gemini_api_key=" chave-teste ")

        protect_mock.assert_called_once_with("chave-teste")
        saved = user_config.load_settings()

        self.assertEqual(
            saved["gemini_key_encrypted"],
            "chave-criptografada"
        )
        self.assertNotIn("chave-teste", self.config_file.read_text(
            encoding="utf-8"
        ))

    # Simula a descriptografia da chave armazenada.
    def test_reads_decrypted_api_key(self):
        user_config.save_settings({
            "gemini_key_encrypted": "valor-criptografado"
        })

        with patch.object(
            user_config, "unprotect_secret", return_value="chave-decodificada"
        ) as decrypt_mock:
            result = user_config.get_gemini_api_key()

        decrypt_mock.assert_called_once_with("valor-criptografado")
        self.assertEqual(result, "chave-decodificada")

    # Remove a chave armazenada quando solicitado.
    def test_clears_api_key(self):
        user_config.save_settings({
            "gemini_key_encrypted": "chave-antiga"
        })

        user_config.update_settings(clear_gemini_key=True)

        self.assertNotIn(
            "gemini_key_encrypted",
            user_config.load_settings()
        )

    # Não substitui uma chave existente por uma entrada vazia.
    def test_ignores_blank_api_key(self):
        user_config.save_settings({
            "gemini_key_encrypted": "chave-antiga"
        })

        user_config.update_settings(gemini_api_key="   ")

        self.assertEqual(
            user_config.load_settings()["gemini_key_encrypted"],
            "chave-antiga"
        )

    # Rejeita identificadores inválidos de modelos Gemini.
    def test_rejects_invalid_gemini_model(self):
        invalid_models = ("modelo inválido", "modelo/teste", "x" * 101)

        for model in invalid_models:
            with self.subTest(model=model):
                with self.assertRaises(ValueError):
                    user_config.update_settings(gemini_model=model)

    # Rejeita identificadores inválidos de modelos Ollama.
    def test_rejects_invalid_ollama_model(self):
        invalid_models = ("modelo inválido", "modelo?teste", "x" * 121)

        for model in invalid_models:
            with self.subTest(model=model):
                with self.assertRaises(ValueError):
                    user_config.update_settings(ollama_model=model)

    # Confirma que a presença da chave é identificada corretamente.
    def test_checks_gemini_key_presence(self):
        with patch.object(
            user_config, "get_gemini_api_key", return_value="chave"
        ):
            self.assertTrue(user_config.has_gemini_key())

        with patch.object(
            user_config, "get_gemini_api_key", return_value=""
        ):
            self.assertFalse(user_config.has_gemini_key())

    # Confirma a codificação e a decodificação Base64 do conteúdo simulado.
    def test_secret_base64_conversion(self):
        encrypted_data = b"conteudo-simulado"

        with patch.object(
            user_config, "_crypt", return_value=encrypted_data
        ):
            encoded = user_config.protect_secret("chave-teste")

        self.assertEqual(
            base64.b64decode(encoded),
            encrypted_data
        )

        with patch.object(
            user_config, "_crypt", return_value=b"chave-teste"
        ) as decrypt_mock:
            decoded = user_config.unprotect_secret(encoded)

        decrypt_mock.assert_called_once_with(
            encrypted_data, decrypt=True
        )
        self.assertEqual(decoded, "chave-teste")

    # Rejeita conteúdo que não seja Base64 válido.
    def test_rejects_invalid_encrypted_key(self):
        with self.assertRaises(ValueError):
            user_config.unprotect_secret("###invalido###")


if __name__ == "__main__":
    unittest.main()
