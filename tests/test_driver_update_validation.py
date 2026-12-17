import unittest
from fastapi import HTTPException
from backend.tools import install_driver_update


class DriverUpdateValidationTests(unittest.TestCase):
    # Confirma que identificadores inválidos são rejeitados.
    def test_rejects_invalid_update_id(self):
        with self.assertRaises(HTTPException) as context:
            install_driver_update("id-invalido", 1)

        self.assertEqual(context.exception.status_code, 400)

    # Confirma que revisões inválidas são rejeitadas.
    def test_rejects_zero_revision(self):
        update_id = "12345678-1234-1234-1234-123456789abc"

        with self.assertRaises(HTTPException) as context:
            install_driver_update(update_id, 0)

        self.assertEqual(context.exception.status_code, 400)

    # Booleanos não podem ser aceitos como números de revisão.
    def test_rejects_boolean_revision(self):
        update_id = "12345678-1234-1234-1234-123456789abc"

        with self.assertRaises(HTTPException) as context:
            install_driver_update(update_id, True)

        self.assertEqual(context.exception.status_code, 400)

    # Confirma que revisões negativas são rejeitadas.
    def test_rejects_negative_revision(self):
        update_id = "12345678-1234-1234-1234-123456789abc"

        with self.assertRaises(HTTPException) as context:
            install_driver_update(update_id, -1)

        self.assertEqual(context.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
