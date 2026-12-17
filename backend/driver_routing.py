import re
import unicodedata


def detect_driver_request(message):
    # Normaliza o texto para reconhecer variações com e sem acentos.
    lower_message = message.strip().casefold()
    normalized_message = "".join(
        char for char in unicodedata.normalize("NFD", lower_message)
        if unicodedata.category(char) != "Mn"
    )

    driver_context = ("driver", "drivers", "controlador", "controladores")

    if not any(term in normalized_message for term in driver_context):
        return None

    # Prioriza pedidos de pesquisa de atualizações.
    update_context = ("atualiza", "atualize", "atualizar", "atualizado", "atualizados")
    if any(term in normalized_message for term in update_context):
        return {
            "summary": "Pesquisar atualizações de drivers oferecidas pelo Windows Update.",
            "actions": [{"action": "search_driver_updates", "arguments": {}}],
        }

    # Reconhece pedidos de listagem e perguntas sobre o estado dos drivers.
    list_pattern = (
        r"\b(listar|liste|mostre|mostrar|exibir|exiba|ver|consultar|quais)\b"
        r"|"
        r"\b(estado|status|situacao|funcionamento|funcionando|instalados?)\b"
    )

    if re.search(list_pattern, normalized_message):
        return {
            "summary": "Listar os drivers instalados no Windows.",
            "actions": [{"action": "list_drivers", "arguments": {}}],
        }

    return None