import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from subprocess import CompletedProcess, TimeoutExpired

from fastapi import HTTPException
from backend.tools import install_driver_update


class DriverUpdateExecutionTests(unittest.TestCase):
    update_id = "12345678-1234-1234-1234-123456789abc"

    # Redireciona os backups para uma pasta temporária e simula o PowerShell.
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)

        self.data_patch = patch(
            "backend.tools.DATA_DIR",
            Path(self.temp_dir.name)
        )
        self.which_patch = patch(
            "backend.tools.shutil.which",
            return_value="powershell.exe"
        )

        self.data_patch.start()
        self.which_patch.start()

        self.addCleanup(self.data_patch.stop)
        self.addCleanup(self.which_patch.stop)

    # Confirma o tratamento de uma falha estruturada do Windows Update.
    def test_returns_structured_installation_failure(self):
        payload = {
            "success": False,
            "message": "Falha simulada no download",
            "stage": "download",
            "installation_may_be_partial": False,
        }

        simulated = CompletedProcess(
            args=[],
            returncode=0,
            stdout="NOVA_RESULT:" + json.dumps(payload),
            stderr="",
        )

        with patch("backend.tools.subprocess.run", return_value=simulated):
            result = install_driver_update(self.update_id, 1)

        self.assertFalse(result["success"])
        self.assertEqual(result["stage"], "download")
        self.assertFalse(result["installation_may_be_partial"])

    # Confirma o aviso de possível execução parcial após timeout.
    def test_handles_timeout(self):
        with patch(
            "backend.tools.subprocess.run",
            side_effect=TimeoutExpired("powershell.exe", 1800)
        ):
            with self.assertRaises(HTTPException) as context:
                install_driver_update(self.update_id, 1)

        self.assertEqual(context.exception.status_code, 504)

    # Confirma o tratamento de falha inesperada do processo.
    def test_handles_process_failure(self):
        simulated = CompletedProcess(
            args=[],
            returncode=1,
            stdout="",
            stderr="Falha simulada",
        )

        with patch("backend.tools.subprocess.run", return_value=simulated):
            result = install_driver_update(self.update_id, 1)

        self.assertFalse(result["success"])
        self.assertEqual(result["stage"], "processo")
        self.assertTrue(result["installation_may_be_partial"])


    # Rejeita respostas sem o marcador esperado.
    def test_rejects_missing_result_marker(self):
        simulated = CompletedProcess(
            args=[], returncode=0,
            stdout="Nenhum resultado encontrado", stderr=""
        )

        with patch("backend.tools.subprocess.run", return_value=simulated):
            with self.assertRaises(HTTPException) as context:
                install_driver_update(self.update_id, 1)

        self.assertEqual(context.exception.status_code, 502)

    # Rejeita conte?do que n?o seja um JSON v?lido.
    def test_rejects_malformed_json(self):
        simulated = CompletedProcess(
            args=[], returncode=0,
            stdout="NOVA_RESULT:{json-invalido}", stderr=""
        )

        with patch("backend.tools.subprocess.run", return_value=simulated):
            with self.assertRaises(HTTPException) as context:
                install_driver_update(self.update_id, 1)

        self.assertEqual(context.exception.status_code, 502)

    # Rejeita JSON sem o campo success booleano.
    def test_rejects_invalid_payload_structure(self):
        payload = {"message": "Resposta incompleta"}
        simulated = CompletedProcess(
            args=[], returncode=0,
            stdout="NOVA_RESULT:" + json.dumps(payload), stderr=""
        )

        with patch("backend.tools.subprocess.run", return_value=simulated):
            with self.assertRaises(HTTPException) as context:
                install_driver_update(self.update_id, 1)

        self.assertEqual(context.exception.status_code, 502)


if __name__ == "__main__":
    unittest.main()
