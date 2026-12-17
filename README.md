# NOVA-AI

### Seu assistente de inteligência artificial para Windows

A **NOVA-AI** é um assistente de inteligência artificial desenvolvido para Windows, criado para integrar conversas com IA, gerenciamento do computador e automação de tarefas em uma única aplicação desktop.

O projeto combina modelos de inteligência artificial locais e serviços em nuvem, permitindo que o usuário interaja com o computador por meio de linguagem natural.

Mais do que responder perguntas, a NOVA-AI foi projetada para utilizar ferramentas do sistema operacional, auxiliar na organização de arquivos, gerenciar aplicativos, consultar informações do computador e realizar operações mediante autorização.

O objetivo é tornar tarefas técnicas e administrativas do Windows mais acessíveis, organizadas e simples de executar.

---

## Índice

- [Sobre o projeto](#sobre-o-projeto)
- [Principais funcionalidades](#principais-funcionalidades)
- [Inteligência artificial](#inteligência-artificial)
- [Central Windows](#central-windows)
- [Gerenciamento de arquivos](#gerenciamento-de-arquivos)
- [Gerenciamento de aplicativos](#gerenciamento-de-aplicativos)
- [Tecnologias utilizadas](#tecnologias-utilizadas)
- [Requisitos](#requisitos)
- [Instalação para usuários](#instalação-para-usuários)
- [Instalação para desenvolvedores](#instalação-para-desenvolvedores)
- [Configuração dos provedores de IA](#configuração-dos-provedores-de-ia)
- [Como utilizar](#como-utilizar)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Armazenamento de dados](#armazenamento-de-dados)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Testes](#testes)
- [Solução de problemas](#solução-de-problemas)
- [Contribuições](#contribuições)
- [Licença](#licença)
- [Sobre o desenvolvedor](#sobre-o-desenvolvedor)

---

## Sobre o projeto

A NOVA-AI é um projeto integrador desenvolvido na área de Tecnologia da Informação e Desenvolvimento de Sistemas.

Sua proposta é aproximar a inteligência artificial das tarefas realizadas diariamente no computador.

Enquanto um chatbot convencional se concentra principalmente em conversas, a NOVA-AI também possui ferramentas que permitem interagir com recursos do Windows.

A aplicação possui uma arquitetura dividida em duas partes principais:

- **Frontend:** interface gráfica responsável pela interação com o usuário.
- **Backend:** responsável pelo processamento das solicitações, comunicação com os provedores de IA, gerenciamento de dados e execução das ferramentas.

O projeto utiliza uma API local para conectar essas partes e organizar as operações realizadas pelo assistente.

### Objetivos do projeto

- Integrar inteligência artificial ao ambiente Windows.
- Simplificar tarefas administrativas e cotidianas.
- Facilitar o gerenciamento de arquivos e aplicativos.
- Centralizar ferramentas úteis do sistema operacional.
- Permitir a utilização de modelos locais e serviços em nuvem.
- Desenvolver mecanismos de autorização para operações realizadas pelo assistente.

---

## Principais funcionalidades

### Inteligência artificial

- Integração com Google Gemini.
- Integração com Ollama.
- Utilização de modelos locais e modelos em nuvem.
- Seleção de provedor de inteligência artificial.
- Modo automático de utilização dos provedores disponíveis.
- Alternativa de processamento local quando configurada.
- Histórico de conversas.
- Memória organizada por perfil.
- Análise de imagens.
- Análise de vídeos.

### Gerenciamento de arquivos

- Listagem de arquivos e pastas.
- Pesquisa e organização de arquivos.
- Criação de arquivos.
- Criação de pastas.
- Leitura de documentos.
- Edição de arquivos de texto.
- Renomeação de arquivos.
- Movimentação de arquivos.
- Exclusão com mecanismos de proteção.
- Download de arquivos, quando permitido.
- Visualização de formatos compatíveis.

Entre os formatos de documentos contemplados estão TXT, MD, JSON, CSV, PDF, DOCX e XLSX, conforme as ferramentas disponíveis.

### Gerenciamento de aplicativos

Integração com o Windows Package Manager (WinGet).

Recursos:

- Pesquisa de aplicativos.
- Consulta de informações dos pacotes.
- Listagem de aplicativos instalados.
- Instalação de aplicativos.
- Desinstalação de aplicativos.
- Validação de pacotes antes da instalação.
- Proteções contra operações ambíguas e remoção de componentes protegidos.

As operações que alteram o computador dependem das validações e autorizações aplicáveis.

### Histórico e memória

A NOVA-AI possui mecanismos para organizar conversas e informações armazenadas localmente.

Recursos:

- Histórico de conversas.
- Organização por conversação.
- Gerenciamento de memória.
- Separação de dados por perfil.
- Armazenamento local das informações da aplicação.

---

## Central Windows

A Central Windows reúne ferramentas voltadas à consulta, manutenção e gerenciamento do sistema operacional.

A proposta é facilitar o acesso a informações e operações que normalmente exigiriam a utilização de diferentes ferramentas do Windows.

### Informações do computador

Permite consultar informações sobre o ambiente de hardware e sistema, incluindo dados como:

- Processador.
- Memória RAM.
- Armazenamento.
- Sistema operacional.
- Informações gerais do computador.

### Central de Drivers

A Central de Drivers permite consultar os drivers instalados e verificar atualizações disponibilizadas pelo Windows Update.

Recursos:

- Listagem dos drivers instalados.
- Consulta de informações dos dispositivos.
- Identificação de fabricante e versão.
- Consulta de datas e informações disponíveis.
- Filtros para facilitar a localização de drivers.
- Pesquisa de atualizações oferecidas pelo Windows Update.

A disponibilidade das atualizações depende do próprio Windows Update e dos dispositivos identificados pelo sistema.

### Central de Limpeza

A Central de Limpeza foi desenvolvida para analisar arquivos temporários e identificar possíveis oportunidades de liberação de espaço.

Recursos:

- Análise de arquivos temporários.
- Identificação de candidatos à limpeza.
- Estimativa do espaço que pode ser liberado.
- Apresentação de relatórios.
- Preparação de propostas para operações de limpeza.
- Execução de operações autorizadas.

A análise e a exclusão são etapas distintas. A identificação de arquivos não significa que eles serão removidos automaticamente.

---

## Gerenciamento de arquivos

O gerenciamento de arquivos é uma das funcionalidades centrais da NOVA-AI.

O assistente pode utilizar ferramentas específicas para trabalhar com arquivos dentro dos locais autorizados.

As operações são submetidas às regras de permissões e validações do backend.

### Área de trabalho

A aplicação possui uma área de trabalho própria, utilizada para organizar arquivos relacionados às operações do assistente.

### Documentos

O sistema contempla operações de leitura e criação de documentos em formatos compatíveis.

Entre eles:

- TXT: arquivos de texto.
- MD: documentos Markdown.
- JSON: arquivos estruturados.
- CSV: dados separados por delimitadores.
- PDF: documentos portáteis.
- DOCX: documentos do Microsoft Word.
- XLSX: planilhas do Microsoft Excel.

A edição direta é destinada aos formatos de texto compatíveis. Documentos estruturados, como PDF, DOCX e XLSX, possuem regras específicas para leitura e criação.

---

## Gerenciamento de aplicativos

A integração com o WinGet permite que a NOVA-AI consulte e gerencie aplicativos disponíveis no Windows.

O fluxo de gerenciamento utiliza validações para reduzir riscos de instalação ou remoção incorreta.

### Instalação

1. O usuário solicita a pesquisa de um aplicativo.
2. A aplicação consulta os pacotes disponíveis.
3. O resultado é apresentado ao usuário.
4. Uma proposta de instalação pode ser preparada.
5. O usuário revisa e autoriza a operação.

### Desinstalação

A desinstalação também utiliza validações e confirmação explícita.

Componentes protegidos pelo sistema não devem ser removidos por meio da ferramenta.

A execução depende da disponibilidade do WinGet e das condições do ambiente Windows.

---

## Tecnologias utilizadas

### Backend

| Tecnologia | Utilização |
|---|---|
| Python | Linguagem principal |
| FastAPI | Desenvolvimento da API |
| Uvicorn | Servidor da aplicação |
| PyWebView | Integração com a interface desktop |
| SQLite | Banco de dados local |
| Pydantic | Validação de dados |
| Requests | Comunicação HTTP |
| PSUtil | Informações do sistema |
| Send2Trash | Operações de exclusão para a Lixeira |
| PowerShell | Integração com recursos do Windows |

### Frontend

| Tecnologia | Utilização |
|---|---|
| React | Construção da interface |
| TypeScript | Tipagem e organização do código |
| Vite | Desenvolvimento e build |
| Lucide React | Ícones |
| React Markdown | Renderização de conteúdo Markdown |

### Inteligência artificial

- Google Gemini API.
- Ollama.
- Modelos compatíveis com Ollama.

### Ferramentas de desenvolvimento e distribuição

- Git e GitHub.
- Node.js e npm.
- PyInstaller.
- Inno Setup.

---

## Requisitos

### Para utilizar a aplicação

- Windows 10 ou Windows 11 de 64 bits.
- Espaço disponível para a aplicação e seus dados.
- Memória suficiente para as operações realizadas.
- Conexão com a internet para serviços em nuvem e operações que dependam de acesso externo.
- Chave de API do Gemini, caso esse provedor seja utilizado.
- Ollama instalado e configurado, caso sejam utilizados modelos locais.

O desempenho dos modelos locais depende principalmente do hardware disponível, incluindo processador, memória RAM e GPU.

### Para executar o código-fonte

- Windows 10 ou Windows 11.
- Python compatível com as dependências do projeto.
- Node.js e npm.
- Git.
- Ollama, opcionalmente.

As versões utilizadas durante o desenvolvimento incluem Python 3.15 e Node.js 24.

A compatibilidade com outras versões deve ser verificada conforme as dependências e a configuração do ambiente.

---

## Instalação para usuários

Quando uma versão compilada estiver disponibilizada na seção **Releases** do GitHub, será possível instalar a NOVA-AI por meio do instalador publicado.

Procedimento:

1. Acesse a seção Releases do repositório.
2. Baixe o instalador disponibilizado.
3. Execute o arquivo.
4. Siga as instruções de instalação.
5. Abra a NOVA-AI.
6. Configure o provedor de inteligência artificial desejado.

Utilize somente arquivos disponibilizados nos canais oficiais do projeto.

**Observação:** a publicação de uma versão compilada depende da conclusão dos testes e da disponibilização oficial do instalador.

---

## Instalação para desenvolvedores

### 1. Clonar o repositório

Abra o PowerShell:

```powershell
git clone URL_DO_REPOSITORIO
```

Entre na pasta:

```powershell
cd NOVA-AI
```

### 2. Criar o ambiente virtual

```powershell
python -m venv .venv
```

Ative o ambiente:

```powershell
.\.venv\Scripts\Activate.ps1
```

### 3. Instalar as dependências Python

```powershell
pip install -r requirements.txt
```

### 4. Instalar as dependências do frontend

```powershell
cd frontend
npm install
```

Volte à raiz do projeto:

```powershell
cd ..
```

### 5. Configurar a aplicação

Consulte o arquivo de exemplo:

```text
backend/.env.example
```

Caso sejam necessárias configurações adicionais de ambiente, utilize esse arquivo como referência.

As credenciais dos provedores devem ser configuradas pelos mecanismos disponíveis na aplicação. Não publique chaves ou credenciais no repositório.

### 6. Executar a aplicação

Na raiz do projeto, com o ambiente virtual ativado:

```powershell
python -m backend.desktop
```

O módulo desktop realiza a inicialização do ambiente da aplicação, incluindo o backend local.

---

## Configuração dos provedores de IA

A NOVA-AI possui integração com dois provedores principais.

### Google Gemini

O Google Gemini permite utilizar modelos de inteligência artificial hospedados na infraestrutura do Google.

Para configurar:

1. Acesse o Google AI Studio.
2. Gere uma chave de API.
3. Abra as configurações da NOVA-AI.
4. Acesse as configurações dos provedores.
5. Informe a chave de API.
6. Selecione o modelo disponível.
7. Utilize a opção de teste de conexão.

Site oficial:

https://aistudio.google.com/

A chave configurada pela aplicação utiliza armazenamento protegido no Windows.

Cada usuário deve respeitar as condições de utilização, limites e políticas do serviço do Google.

**Nunca publique sua chave de API no GitHub.**

### Ollama

O Ollama permite executar modelos de inteligência artificial localmente.

Site oficial:

https://ollama.com/

Depois de instalar o Ollama, é possível baixar um modelo pelo terminal:

```powershell
ollama pull qwen2.5:3b
```

Para consultar os modelos instalados:

```powershell
ollama list
```

Para verificar a disponibilidade do servidor local:

```powershell
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

A configuração do provedor e a seleção do modelo podem ser realizadas nas configurações da NOVA-AI.

O desempenho depende dos recursos de hardware disponíveis e da compatibilidade do modelo escolhido.

### Modo automático

O modo automático permite que a aplicação utilize os provedores conforme a configuração e a disponibilidade.

A estratégia de seleção e fallback depende das configurações implementadas no backend.

---

## Como utilizar

Depois de iniciar a aplicação:

1. Abra a NOVA-AI.
2. Configure ou selecione o provedor de inteligência artificial.
3. Inicie uma conversa.
4. Escreva sua solicitação em linguagem natural.
5. Revise as propostas de operações quando forem apresentadas.
6. Autorize somente as ações que desejar executar.

### Exemplos de solicitações

**Conversação:**

```text
Explique a diferença entre memória RAM e armazenamento SSD.
```

**Informações do computador:**

```text
Mostre as informações do meu computador.
```

**Drivers:**

```text
Liste os drivers instalados.
```

**Atualizações:**

```text
Verifique se existem atualizações de drivers disponíveis.
```

**Limpeza:**

```text
Analise os arquivos temporários do Windows e informe quanto espaço pode ser liberado.
```

**Gerenciamento de aplicativos:**

```text
Pesquise aplicativos de edição de código disponíveis pelo WinGet.
```

**Arquivos:**

```text
Crie uma pasta chamada Projetos na minha área de trabalho.
```

**Documentos:**

```text
Crie um documento com um resumo sobre segurança digital.
```

**Vídeos:**

```text
Analise este vídeo e apresente um resumo do conteúdo.
```

A execução depende das ferramentas disponíveis, dos arquivos selecionados, das permissões e da configuração da aplicação.

---

## Estrutura do projeto

A estrutura principal do repositório está organizada da seguinte maneira:

```text
NOVA-AI/
│
├── backend/
│   ├── desktop.py
│   ├── main.py
│   ├── tools.py
│   ├── permissions.py
│   ├── user_config.py
│   ├── driver_routing.py
│   └── .env.example
│
├── frontend/
│   ├── src/
│   │   ├── assets/
│   │   ├── App.tsx
│   │   ├── App.css
│   │   └── index.css
│   ├── public/
│   └── package.json
│
├── instalador/
│   └── identidade/
│       └── NOVA-AI.iss
│
├── tests/
│
├── .gitignore
├── LICENSE
├── NOVA-AI.spec
├── requirements.txt
├── INICIAR_NOVA_AI.bat
└── README.md
```

A estrutura apresentada representa os principais diretórios e arquivos do projeto. Outros arquivos de configuração e recursos podem existir conforme a versão.

### Principais arquivos

| Arquivo | Responsabilidade |
|---|---|
| `backend/desktop.py` | Inicialização da aplicação desktop |
| `backend/main.py` | API, rotas e integração com IA |
| `backend/tools.py` | Ferramentas e operações do sistema |
| `backend/permissions.py` | Controle de caminhos e permissões |
| `backend/user_config.py` | Configurações protegidas dos provedores |
| `backend/driver_routing.py` | Reconhecimento de solicitações relacionadas a drivers |
| `frontend/src/App.tsx` | Interface principal |
| `requirements.txt` | Dependências Python |
| `frontend/package.json` | Dependências e scripts do frontend |
| `NOVA-AI.spec` | Configuração do PyInstaller |
| `LICENSE` | Termos da licença MIT |

---

## Armazenamento de dados

A NOVA-AI utiliza armazenamento local para organizar informações da aplicação.

O diretório principal de dados é:

```text
%LOCALAPPDATA%\NOVA-AI
```

Essa pasta pode conter:

- Banco de dados SQLite.
- Histórico de conversas.
- Dados de memória.
- Arquivos da área de trabalho.
- Vídeos utilizados pela aplicação.
- Configurações locais.
- Credenciais protegidas.

A aplicação também utiliza mecanismos de separação de dados por perfil.

Recomenda-se realizar cópias de segurança dos dados importantes antes de reinstalar ou remover a aplicação.

---

## Segurança e privacidade

Como a NOVA-AI possui ferramentas capazes de interagir com o computador, a segurança é uma parte importante de sua arquitetura.

O projeto utiliza mecanismos de validação, permissões e propostas de ações para controlar operações que podem modificar arquivos ou configurações.

### Mecanismos de proteção

- Validação de caminhos autorizados.
- Restrição de acesso a diretórios.
- Proteção de operações em áreas sensíveis.
- Confirmação explícita de ações propostas.
- Validação de operações antes da execução.
- Proteção contra remoção de componentes críticos.
- Armazenamento protegido de credenciais no Windows.

### Autorizações

Quando uma operação exige confirmação, a aplicação apresenta uma proposta para revisão.

O usuário deve conferir os detalhes antes de autorizar.

A inteligência artificial pode cometer erros. Portanto, recomenda-se não aprovar operações que não sejam compreendidas ou reconhecidas.

### Dados enviados a serviços externos

Quando o Google Gemini é utilizado, as solicitações encaminhadas ao modelo são processadas pelo serviço do Google, conforme suas políticas e condições.

Quando o Ollama é utilizado, o processamento do modelo ocorre localmente, no computador.

Entretanto, outras operações da aplicação podem depender de conexão com a internet.

A utilização de modelos locais não significa que todas as funcionalidades da aplicação sejam necessariamente offline.

---

## Testes

O projeto possui uma suíte de testes automatizados com módulos voltados a diferentes partes do backend.

Entre as áreas contempladas estão:

- Banco de dados.
- Conversas.
- Edição de conversas.
- Memória.
- Configurações de usuário.
- Permissões.
- Gerenciamento de arquivos.
- Movimentação de arquivos.
- Reconhecimento de solicitações relacionadas a drivers.
- Validação e execução de propostas de atualização de drivers.

### Executar os testes

Na raiz do projeto:

```powershell
python -m unittest discover -s tests -v
```

Durante a validação de desenvolvimento, foram aprovados **126 testes automatizados**, sem falhas ou erros naquela execução.

Esse resultado representa os testes existentes e executados naquele momento. Não significa cobertura integral nem garantia de ausência de erros em todos os computadores e cenários.

Além dos testes automatizados, a aplicação deve ser validada manualmente em diferentes ambientes Windows.

---

## Solução de problemas

### Nenhuma IA está disponível

Verifique:

- Se o provedor está configurado.
- Se a chave do Gemini está válida.
- Se o Ollama está instalado, caso seja utilizado.
- Se o servidor do Ollama está respondendo.
- Se existe um modelo instalado.
- Se o nome do modelo está correto.

Para consultar modelos locais:

```powershell
ollama list
```

### Erro de conexão com o Ollama

Verifique se o serviço está disponível:

```powershell
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

Se o servidor não responder, verifique a instalação e a inicialização do Ollama.

### Erro de conexão com o Gemini

Confira:

- Se a chave foi configurada corretamente.
- Se existe conexão com a internet.
- Se o modelo selecionado está disponível.
- Se a utilização da API está dentro dos limites do serviço.

### Erro ao instalar dependências Python

Com o ambiente virtual ativado:

```powershell
pip install -r requirements.txt
```

### Erro no frontend

Dentro da pasta `frontend`:

```powershell
npm install
npm run build
```

### Problemas com modelos locais

Verifique:

- Memória RAM disponível.
- Memória de vídeo disponível.
- Compatibilidade do modelo.
- Drivers da GPU.
- Compatibilidade do Ollama com o hardware.

---

## Contribuições

Contribuições são bem-vindas.

Se você deseja colaborar com o projeto:

1. Faça um fork do repositório.
2. Crie uma branch para sua alteração.
3. Implemente a melhoria.
4. Execute os testes aplicáveis.
5. Documente as mudanças.
6. Envie um Pull Request explicando o que foi modificado.

Relatos de problemas, sugestões e melhorias também são importantes para a evolução da NOVA-AI.

Ao contribuir, evite enviar:

- Chaves de API.
- Senhas e tokens.
- Arquivos pessoais.
- Bancos de dados com informações reais.
- Executáveis desnecessários.
- Modelos de inteligência artificial pesados.

---

## Licença

Este projeto está licenciado sob os termos da **MIT License**.

Copyright (c) 2026 Kassio Silva Costa de Paula.

A licença permite utilizar, copiar, modificar, distribuir e comercializar o software, desde que sejam mantidos os avisos de copyright e os termos exigidos pela licença.

Consulte o arquivo [`LICENSE`](LICENSE) para acessar o texto completo.

---

## Sobre o desenvolvedor

**Kassio Silva Costa de Paula**

Desenvolvedor da NOVA-AI, projeto criado na área de Tecnologia da Informação e Desenvolvimento de Sistemas.

O projeto reúne estudos e desenvolvimento prático em:

- Inteligência artificial.
- Desenvolvimento de software.
- Python e TypeScript.
- Automação no Windows.
- Desenvolvimento de aplicações desktop.
- Integração entre sistemas.
- Segurança e gerenciamento de permissões.

### NOVA-AI

**Inteligência artificial integrada ao computador.**

Um projeto em evolução, com foco em produtividade, automação e integração entre inteligência artificial e Windows.