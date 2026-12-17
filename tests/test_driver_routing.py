import unittest
from backend.driver_routing import detect_driver_request


class DriverRoutingTests(unittest.TestCase):
    # Confirma o reconhecimento de pedidos para listar drivers.
    def test_list_drivers(self):
        result = detect_driver_request("Liste os drivers instalados")
        self.assertEqual(result["actions"][0]["action"], "list_drivers")

    # Confirma o reconhecimento de pedidos de atualização.
    def test_search_driver_updates(self):
        result = detect_driver_request("Verifique atualizações de drivers")
        self.assertEqual(result["actions"][0]["action"], "search_driver_updates")

    # Reconhece perguntas sobre o funcionamento dos drivers.
    def test_driver_status_question(self):
        result = detect_driver_request("Meus drivers estão funcionando bem?")
        self.assertEqual(result["actions"][0]["action"], "list_drivers")

    # Reconhece palavras sem acentuação.
    def test_unaccented_update_request(self):
        result = detect_driver_request("Verifique atualizacoes de drivers")
        self.assertEqual(result["actions"][0]["action"], "search_driver_updates")

    # Reconhece perguntas sobre a situação dos controladores.
    def test_controller_status_question(self):
        result = detect_driver_request("Qual a situacao dos controladores?")
        self.assertEqual(result["actions"][0]["action"], "list_drivers")

    # Não encaminha mensagens sem relação com drivers.
    def test_unrelated_message(self):
        self.assertIsNone(detect_driver_request("Liste os aplicativos instalados"))

    # Não interpreta uma menção isolada a drivers como uma ação.
    def test_driver_without_request(self):
        self.assertIsNone(detect_driver_request("Tenho drivers no computador"))

    # A pesquisa de atualizações tem prioridade sobre a listagem.
    def test_update_request_has_priority(self):
        result = detect_driver_request("Liste os drivers e verifique atualizações")
        self.assertEqual(result["actions"][0]["action"], "search_driver_updates")


if __name__ == "__main__":
    unittest.main()