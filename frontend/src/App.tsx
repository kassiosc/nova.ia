import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Activity, Bot, Brain, Check, CheckCircle2, Copy, Cpu,
  FileText, Film, Folder, FolderOpen, HardDrive, History, ImagePlus,
  LayoutGrid, MessageSquare, Monitor, PanelLeftClose, PanelLeftOpen,
  Paperclip, Pencil, Plus, RefreshCw, Send, Settings, ShieldCheck,
  CircleHelp, Sparkles, Thermometer, Trash2, Wrench, X, Zap,
} from "lucide-react";
import "./App.css";

// Endereço base da API local FastAPI
const API = "http://127.0.0.1:8000";

// Ponte com a janela desktop PyWebView
declare global {
  interface Window {
    pywebview?: {
      api?: {
        select_folder: () => Promise<{ path: string } | null>;
        get_authorized_folders: () => Promise<string[]>;
        revoke_folder: (path: string) => Promise<unknown>;
      };
    };
  }
}

// Tipagens principais de mensagens, conversas e sistema
type Message = {
  id?: number;
  role: "user" | "assistant";
  content: string;
  imagePreview?: string;
  videoId?: string;
  videoName?: string;
  videoMimeType?: string;
  videoPreview?: string;
  proposals?: Proposal[];
  provider?: string;
};

type Conversation = {
  id: number;
  title: string;
  updated_at: string;
  message_count: number;
};

type Proposal = {
  id: number;
  action: string;
  arguments: Record<string, unknown>;
  status: string;
  summary?: string;
};

type Memory = {
  id: number;
  category: string;
  content: string;
};

type FileItem = {
  name: string;
  type: "file" | "folder";
  size?: number | null;
};

// Tipagens de hardware e métricas do sistema
type SystemInfo = {
  computer: string;
  operating_system: string;
  processor: string;
  cpu_cores: number;
  cpu_physical_cores?: number | null;
  cpu_logical_cores?: number | null;
  cpu_frequency_ghz?: number | null;
  cpu_max_frequency_ghz?: number | null;
  cpu_usage: number;
  ram_total_gb: number;
  ram_used_gb: number;
  ram_percent: number;
  disk_total_gb: number;
  disk_free_gb: number;
  physical_disks?: Array<{
    model?: string | null;
    manufacturer?: string | null;
    interface_type?: string | null;
    media_type?: string | null;
    status?: string | null;
    size_gb?: number | null;
  }>;
  gpu_name?: string | null;
  gpu_memory_gb?: number | null;
  gpu_driver_version?: string | null;
  motherboard_manufacturer?: string | null;
  motherboard_model?: string | null;
  motherboard_version?: string | null;
  temperature_c?: number | null;
  gpu_temperature_c?: number | null;
};

type HealthResponse = { status: string };
type MemoryResponse = { items: Memory[] };
type FileResponse = { items: FileItem[]; workspace?: string; current_path?: string };
type ChatResponse = { answer: string; provider: string; user_message_id: number; assistant_message_id: number };
type PlanResponse = { summary?: string; proposals?: Proposal[]; user_message_id: number; assistant_message_id: number; provider: string };
type ActionResponse = { success?: boolean; result: Record<string, unknown> };

// Tipagens de aplicativos e drivers do Windows
type AppInfo = {
  name: string;
  id: string;
  version: string;
  source?: string;
  local_id?: string;
  installer_type?: string;
  scope?: string;
};

type InstalledAppsResponse = { success: boolean; count: number; apps: AppInfo[] };
type AppsSearchResponse = { query: string; count: number; apps: AppInfo[] };

type DriverInfo = {
  name: string;
  manufacturer: string;
  provider: string;
  version: string;
  date: string;
  inf: string;
  signed: boolean | null;
  class: string;
  device_id: string;
  record_type: string;
  problem_code: number | null;
  problem: string;
  status: string;
};

// Classifica o diagnóstico do driver de forma segura
function getDriverDiagnosticLabel(driver: DriverInfo): string {
  const code = driver.problem_code;
  if (code === 24) return "Possivelmente desconectado";
  if (typeof code === "number" && code !== 0) return `Problema reportado (código ${code})`;
  if (code === 0) return "Sem problema reportado";
  return "Inconclusivo";
}

type DriversResponse = {
  success: boolean;
  count: number;
  drivers: DriverInfo[];
  truncated: boolean;
};

type DriverHardwareDetails = {
  success: boolean;
  device_id: string;
  name: string;
  hardware_ids: string[];
  compatible_ids: string[];
};

type DriverUpdate = {
  title: string;
  description: string;
  update_id: string;
  revision: number;
  downloaded: boolean;
  driver_manufacturer: string;
  driver_model: string;
  driver_provider: string;
  driver_version: string;
  driver_date: string;
  driver_hardware_id?: string;
  driver_class?: string;
  device_status?: number;
  device_problem_number?: number;
};

type DriverUpdatesResponse = {
  success: boolean;
  count: number;
  updates: DriverUpdate[];
  truncated: boolean;
  source: string;
};

// Relaciona atualizações do Windows Update aos dispositivos instalados
function findMatchingDriverDevices(
  update: DriverUpdate,
  drivers: DriverInfo[],
  details: Record<string, DriverHardwareDetails>
): string[] {
  const updateId = update.driver_hardware_id?.trim().toUpperCase();
  if (!updateId) return [];

  return drivers
    .filter((driver) => {
      const hardware = details[driver.device_id];
      if (!hardware) return false;
      const deviceIds = [...hardware.hardware_ids, ...hardware.compatible_ids].map((id) =>
        id.trim().toUpperCase()
      );
      return deviceIds.includes(updateId);
    })
    .map((driver) => driver.name);
}

type ProviderSettings = {
  gemini_configured: boolean;
  gemini_model: string;
  ollama_model: string;
};

type GeminiModel = {
  name: string;
  display_name: string;
};

// Catálogo de modelos locais sugeridos para o Ollama
const OLLAMA_MODEL_CATALOG = [
  { name: "qwen2.5:0.5b", label: "Qwen 2.5 0.5B — muito leve" },
  { name: "qwen2.5:1.5b", label: "Qwen 2.5 1.5B — leve" },
  { name: "qwen2.5:3b", label: "Qwen 2.5 3B — equilibrado" },
  { name: "qwen2.5:7b", label: "Qwen 2.5 7B — intermediário" },
  { name: "llama3.2:1b", label: "Llama 3.2 1B — muito leve" },
  { name: "llama3.2:3b", label: "Llama 3.2 3B — leve" },
  { name: "gemma3:1b", label: "Gemma 3 1B — muito leve" },
  { name: "gemma3:4b", label: "Gemma 3 4B — intermediário" },
  { name: "deepseek-r1:1.5b", label: "DeepSeek R1 1.5B — raciocínio" },
  { name: "deepseek-r1:7b", label: "DeepSeek R1 7B — raciocínio" },
  { name: "qwen2.5-coder:3b", label: "Qwen 2.5 Coder 3B — programação" },
] as const;

type OllamaModel = { name: string; size: number };
type OllamaModelsResponse = {
  available: boolean;
  models: OllamaModel[];
  selected_model: string;
  message?: string;
};

type OllamaInstallJob = {
  job_id: string;
  model: string;
  state: "running" | "completed" | "error";
  status: string;
  completed: number;
  total: number;
};

// Nomes amigáveis das ações do agente
const actionNames: Record<string, string> = {
  list_files: "Consultar arquivos",
  read_file: "Ler arquivo",
  create_file: "Criar arquivo",
  create_folder: "Criar pasta",
  edit_file: "Editar arquivo",
  move_file: "Mover arquivo",
  delete_file: "Enviar para a Lixeira",
  download_file: "Baixar arquivo",
  run_command: "Executar comando",
  search_apps: "Pesquisar aplicativos",
  install_app: "Instalar aplicativo",
  uninstall_app: "Desinstalar aplicativo",
  install_driver_update: "Instalar atualização de driver",
};

// Formata a mensagem de retorno após cada ação executada
function actionResultMessage(action: string, result: Record<string, unknown>): string {
  const path = typeof result.path === "string" ? result.path : "o destino autorizado";

  if (action === "search_apps") {
    const apps = Array.isArray(result.apps) ? result.apps : [];
    if (apps.length === 0) return "Nenhum aplicativo encontrado.";
    const visibleApps = apps.slice(0, 15);
    const lines = visibleApps.map((item) => {
      const app = item as Record<string, unknown>;
      return `- ${String(app.name || "Aplicativo")}\n  ID: ${String(app.id || "Não informado")}\n  Versão: ${String(app.version || "Não informada")}`;
    });
    const hidden = apps.length - visibleApps.length;
    const suffix = hidden > 0 ? `\n\n... e mais ${hidden} aplicativo(s) não exibido(s).` : "";
    return `Pesquisa concluída: ${String(result.count ?? apps.length)} resultado(s).\n\n${lines.join("\n\n")}${suffix}`;
  }

  if (action === "uninstall_app") {
    return typeof result.message === "string"
      ? result.message
      : result.success === true
        ? `Desinstalação concluída: ${String(result.package_id || "aplicativo")}.`
        : "A desinstalação não foi confirmada pelo sistema.";
  }

  if (action === "install_driver_update") {
    const details = [
      typeof result.message === "string" ? result.message : "A instalação do driver não foi confirmada pelo sistema.",
      typeof result.stage === "string" ? `Etapa: ${result.stage}` : "",
      typeof result.error_category === "string" ? `Categoria: ${result.error_category}` : "",
      result.installation_may_be_partial === true
        ? "Atenção: a instalação pode ter sido parcialmente executada. Verifique o Windows Update antes de tentar novamente."
        : "",
    ].filter(Boolean);
    return details.join("\n");
  }

  if (action === "cleanup_temp_files") {
    const moved = Number.isFinite(result.moved_to_trash) ? Number(result.moved_to_trash) : 0;
    const failed = Number.isFinite(result.failed) ? Number(result.failed) : 0;
    const skipped = Number.isFinite(result.skipped) ? Number(result.skipped) : 0;
    const bytes = Number.isFinite(result.bytes_moved) ? Number(result.bytes_moved) : 0;
    const size = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${(bytes / 1024).toFixed(2)} KB`;
    const status = result.success === true && failed === 0
      ? "Limpeza concluída."
      : moved > 0
        ? "Limpeza parcialmente concluída."
        : "Nenhum arquivo foi enviado à Lixeira.";

    return `${status}\nArquivos enviados à Lixeira: ${moved}.\nTamanho correspondente: ${size}.\nFalhas: ${failed}.\nIgnorados: ${skipped}.\nOs arquivos enviados permanecem na Lixeira.`;
  }

  if (action === "install_app") {
    return typeof result.message === "string" ? result.message : `Instalação concluída: ${String(result.package_id || "pacote")}.`;
  }
  if (action === "create_file") return `Arquivo criado com sucesso em ${path}.`;
  if (action === "edit_file") return `Arquivo atualizado com sucesso em ${path}.`;
  if (action === "create_folder") return `Pasta criada com sucesso em ${path}.`;
  if (action === "download_file") return `Download concluído em ${path}.`;
  if (action === "delete_file") return "Item enviado para a Lixeira com sucesso.";
  if (action === "move_file") return `Item movido para ${String(result.destination || "o destino solicitado")}.`;
  if (action === "run_command") {
    return result.return_code === 0
      ? "Comando autorizado executado com sucesso."
      : `O comando terminou com código ${String(result.return_code)}. ${String(result.stderr || "Verifique a mensagem de erro.")}`;
  }
  if (action === "read_file") return `Arquivo lido com sucesso: ${path}.`;
  if (action === "list_files") return `Consulta concluída: ${Array.isArray(result.items) ? result.items.length : 0} itens encontrados.`;
  return "Ação concluída com sucesso.";
}

function App() {
  const profile = "principal";

  // Estados de navegação, conversas e provedor de IA
  const [provider, setProvider] = useState("hybrid");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [composerOptionsOpen, setComposerOptionsOpen] = useState(false);

  // Estados de anexos (imagem e vídeo)
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [chatImagePreview, setChatImagePreview] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [selectedVideo, setSelectedVideo] = useState<File | null>(null);
  const [chatVideoPreview, setChatVideoPreview] = useState<string | null>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [page, setPage] = useState<"chat" | "files" | "memory" | "settings" | "drivers" | "windows" | "apps" | "cleanup">("chat");

  // Controla a apresentação inicial da Central de Ajuda
  const [helpOpen, setHelpOpen] = useState(() => {
    try {
      return localStorage.getItem("nova-ai-help-seen-v1") !== "1";
    } catch {
      return true;
    }
  });
  const [helpAutoShow, setHelpAutoShow] = useState(() => {
    try {
      return localStorage.getItem("nova-ai-help-auto-v1") !== "0";
    } catch {
      return true;
    }
  });

  // Salva a preferência de exibição e encerra a apresentação
  const closeHelp = () => {
    try {
      localStorage.setItem("nova-ai-help-seen-v1", "1");
      localStorage.setItem("nova-ai-help-auto-v1", helpAutoShow ? "1" : "0");
    } catch {
      // Mantém a ajuda funcional mesmo sem armazenamento disponível.
    }
    setHelpOpen(false);
  };

  // Estados da Central de Drivers
  const [drivers, setDrivers] = useState<DriverInfo[]>([]);
  const [driverUpdates, setDriverUpdates] = useState<DriverUpdate[]>([]);
  const [driversLoading, setDriversLoading] = useState(false);
  const [updatesLoading, setUpdatesLoading] = useState(false);
  const [driversError, setDriversError] = useState("");
  const [updatesMessage, setUpdatesMessage] = useState("");
  const [preparingUpdateId, setPreparingUpdateId] = useState<string | null>(null);
  const [driverHardwareDetails, setDriverHardwareDetails] = useState<Record<string, DriverHardwareDetails>>({});
  const [loadingDriverHardwareId, setLoadingDriverHardwareId] = useState<string | null>(null);
  const [driverHardwareError, setDriverHardwareError] = useState<Record<string, string>>({});
  const [driverSearch, setDriverSearch] = useState("");
  const [driverManufacturerFilter, setDriverManufacturerFilter] = useState("all");
  const [driverStatusFilter, setDriverStatusFilter] = useState("all");
  const [driverRecordTypeFilter, setDriverRecordTypeFilter] = useState("all");

  // Estados de Memória, Arquivos e Hardware
  const [memories, setMemories] = useState<Memory[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [fileSearch, setFileSearch] = useState("");
  const [fileTypeFilter, setFileTypeFilter] = useState<"all" | "file" | "folder">("all");
  const [fileSort, setFileSort] = useState<"name-asc" | "name-desc" | "size-asc" | "size-desc">("name-asc");
  const [workspace, setWorkspace] = useState("");
  const [currentFolder, setCurrentFolder] = useState("");
  const [folderRoot, setFolderRoot] = useState("");
  const [folderLoading, setFolderLoading] = useState(false);
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [system, setSystem] = useState<SystemInfo | null>(null);

  // Estados da Central de Aplicativos
  const [installedApps, setInstalledApps] = useState<AppInfo[]>([]);
  const [appSearchResults, setAppSearchResults] = useState<AppInfo[]>([]);
  const [appSearchQuery, setAppSearchQuery] = useState("");
  const [appsLoading, setAppsLoading] = useState(false);
  const [appsMessage, setAppsMessage] = useState("");

  // Estados de formulários e ações pendentes
  const [memoryCategory, setMemoryCategory] = useState("Preferência");
  const [memoryContent, setMemoryContent] = useState("");
  const [notice, setNotice] = useState("");
  const [busyAction, setBusyAction] = useState<number | null>(null);
  const [cleanupFileLimits, setCleanupFileLimits] = useState<Record<number, string>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");

  // Estados de configurações Gemini e Ollama
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [geminiModels, setGeminiModels] = useState<GeminiModel[]>([]);
  const [geminiModelsLoading, setGeminiModelsLoading] = useState(false);
  const [geminiModelsMessage, setGeminiModelsMessage] = useState("");
  const [geminiModel, setGeminiModel] = useState("gemini-3.5-flash-lite");
  const [geminiTestStatus, setGeminiTestStatus] = useState("");
  const [ollamaModels, setOllamaModels] = useState<OllamaModel[]>([]);
  const [ollamaAvailable, setOllamaAvailable] = useState(false);
  const [ollamaModel, setOllamaModel] = useState("llama3");
  const [newOllamaModel, setNewOllamaModel] = useState("");
  const [ollamaModelToUninstall, setOllamaModelToUninstall] = useState("");
  const [ollamaInstallJob, setOllamaInstallJob] = useState<OllamaInstallJob | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Cliente HTTP padrão para comunicação com o backend
  const api = useCallback(async <T = unknown,>(path: string, options: RequestInit = {}): Promise<T> => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        "X-Profile": profile,
        ...(options.headers || {}),
      },
    });

    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { detail?: string };
      throw new Error(data.detail || `Erro ${response.status}`);
    }

    if (response.status === 204) return undefined as T;
    return response.json();
  }, []);

  // Carrega modelos disponíveis do Gemini
  const loadGeminiModels = useCallback(async () => {
    if (!geminiConfigured) {
      setGeminiModels([]);
      setGeminiModelsMessage("Configure a chave Gemini para consultar os modelos.");
      return;
    }

    setGeminiModelsLoading(true);
    setGeminiModelsMessage("");
    try {
      const data = await api<{ available: boolean; models: GeminiModel[] }>("/api/settings/gemini/models");
      setGeminiModels(data.models || []);
      if (!data.models?.length) {
        setGeminiModelsMessage("Nenhum modelo compatível foi encontrado.");
      }
    } catch (error) {
      setGeminiModelsMessage(
        error instanceof Error ? error.message : "Não foi possível carregar os modelos Gemini."
      );
    } finally {
      setGeminiModelsLoading(false);
    }
  }, [api, geminiConfigured]);

  // Carrega configurações de provedores e lista de modelos Ollama
  const loadProviderSettings = useCallback(async () => {
    const data = await api<ProviderSettings>("/api/settings/providers");
    setGeminiConfigured(data.gemini_configured);
    setGeminiModel(data.gemini_model);
    setOllamaModel(data.ollama_model);
  }, [api]);

  const loadOllamaModels = useCallback(async () => {
    const data = await api<OllamaModelsResponse>("/api/ollama/models");
    setOllamaAvailable(data.available);
    setOllamaModels(data.models || []);
    setOllamaModel(data.selected_model);
  }, [api]);

  // Consulta detalhes de hardware de um driver específico
  const loadDriverHardwareDetails = useCallback(async (deviceId: string) => {
    if (!deviceId) return;
    setLoadingDriverHardwareId(deviceId);
    setDriverHardwareError((current) => ({ ...current, [deviceId]: "" }));
    try {
      const data = await api<DriverHardwareDetails>("/api/drivers/details", {
        method: "POST",
        body: JSON.stringify({ device_id: deviceId }),
      });
      setDriverHardwareDetails((current) => ({ ...current, [deviceId]: data }));
    } catch (error) {
      setDriverHardwareError((current) => ({
        ...current,
        [deviceId]: error instanceof Error ? error.message : "Não foi possível consultar os IDs de hardware.",
      }));
    } finally {
      setLoadingDriverHardwareId(null);
    }
  }, [api]);

  // Carrega drivers instalados e verifica atualizações no Windows Update
  const loadDrivers = useCallback(async () => {
    setDriversLoading(true);
    setDriversError("");
    try {
      const data = await api<DriversResponse>("/api/drivers");
      setDrivers(data.drivers || []);
    } catch (error) {
      setDriversError(error instanceof Error ? error.message : "Não foi possível carregar os drivers.");
    } finally {
      setDriversLoading(false);
    }
  }, [api]);

  const loadDriverUpdates = useCallback(async () => {
    setUpdatesLoading(true);
    setUpdatesMessage("");
    try {
      const data = await api<DriverUpdatesResponse>("/api/drivers/updates");
      setDriverUpdates(data.updates || []);
      setUpdatesMessage(
        data.count === 0
          ? "Nenhuma atualização de driver foi oferecida pelo Windows Update."
          : `${data.count} atualização(ões) encontrada(s) pelo Windows Update.`
      );
    } catch (error) {
      setUpdatesMessage(error instanceof Error ? error.message : "Não foi possível consultar atualizações.");
    } finally {
      setUpdatesLoading(false);
    }
  }, [api]);

  // Prepara proposta de atualização de driver e abre o chat para aprovação
  async function prepareDriverUpdate(update: DriverUpdate) {
    const updateKey = `${update.update_id}-${update.revision}`;
    setPreparingUpdateId(updateKey);

    try {
      let conversationId = activeId;
      if (conversationId === null) {
        const created = await api<{ id: number }>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ title: "Atualização de driver" }),
        });
        conversationId = created.id;
        setActiveId(conversationId);
      }

      await api("/api/drivers/updates/propose", {
        method: "POST",
        body: JSON.stringify({
          conversation_id: conversationId,
          update_id: update.update_id,
          revision: update.revision,
        }),
      });

      setPage("chat");
      await loadConversation(conversationId);
      await loadConversations();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível preparar a instalação do driver.");
    } finally {
      setPreparingUpdateId(null);
    }
  }

  // Salva, testa e gerencia modelos Gemini e Ollama
  async function saveProviderSettings(clearKey = false) {
    setSettingsBusy(true);
    try {
      const body: { gemini_model: string; clear_gemini_key: boolean; gemini_api_key?: string } = {
        gemini_model: geminiModel.trim(),
        clear_gemini_key: clearKey,
      };
      if (geminiKey.trim() && !clearKey) body.gemini_api_key = geminiKey.trim();

      const data = await api<ProviderSettings & { success: boolean }>("/api/settings/providers", {
        method: "POST",
        body: JSON.stringify(body),
      });

      setGeminiConfigured(data.gemini_configured);
      setGeminiModel(data.gemini_model);
      setGeminiKey("");
      setNotice("Configurações salvas com sucesso.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao salvar configurações.");
    } finally {
      setSettingsBusy(false);
    }
  }

  async function testGeminiConnection() {
    setGeminiTestStatus("Testando conexão...");
    try {
      const data = await api<{ success: boolean; message: string }>("/api/settings/gemini/test", {
        method: "POST",
      });
      setGeminiTestStatus(data.success ? "Conexão com Gemini funcionando." : "Falha no teste.");
    } catch (error) {
      setGeminiTestStatus(error instanceof Error ? error.message : "Falha ao testar Gemini.");
    }
  }

  async function selectOllamaModel() {
    setSettingsBusy(true);
    try {
      const data = await api<{ success: boolean; selected_model: string }>("/api/ollama/select", {
        method: "POST",
        body: JSON.stringify({ model: ollamaModel }),
      });
      setOllamaModel(data.selected_model);
      setNotice("Modelo Ollama selecionado com sucesso.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao selecionar modelo.");
    } finally {
      setSettingsBusy(false);
    }
  }

  async function uninstallOllamaModel() {
    const model = ollamaModelToUninstall.trim();
    if (!model) {
      setNotice("Selecione um modelo para desinstalar.");
      return;
    }
    if (model === ollamaModel) {
      setNotice("Selecione outro modelo antes de desinstalar o modelo ativo.");
      return;
    }
    if (!window.confirm(`Deseja realmente desinstalar o modelo ${model}?`)) return;

    setSettingsBusy(true);
    try {
      await api<{ success: boolean; removed_model: string }>("/api/ollama/uninstall", {
        method: "POST",
        body: JSON.stringify({ model }),
      });
      await loadOllamaModels();
      setOllamaModelToUninstall("");
      setNotice(`Modelo ${model} desinstalado com sucesso.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao desinstalar o modelo.");
    } finally {
      setSettingsBusy(false);
    }
  }

  // Instala e acompanha o progresso de download de modelos Ollama
  async function installOllamaModel() {
    const model = newOllamaModel.trim();
    if (!model) {
      setNotice("Informe o nome do modelo Ollama.");
      return;
    }

    setSettingsBusy(true);
    setOllamaInstallJob(null);
    try {
      const alreadyInstalled = ollamaModels.some((item) => item.name === model);
      if (alreadyInstalled) {
        const selected = await api<{ success: boolean; selected_model: string }>("/api/ollama/select", {
          method: "POST",
          body: JSON.stringify({ model }),
        });
        setOllamaModel(selected.selected_model);
        setNewOllamaModel("");
        setNotice("Modelo já instalado e selecionado.");
        return;
      }

      const started = await api<{ success: boolean; job_id: string; model: string }>("/api/ollama/install", {
        method: "POST",
        body: JSON.stringify({ model }),
      });

      let job: OllamaInstallJob | null = null;
      for (let attempt = 0; attempt < 1200; attempt++) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
        job = await api<OllamaInstallJob>(`/api/ollama/install/${started.job_id}`);
        setOllamaInstallJob(job);

        if (job.state === "completed") {
          await loadOllamaModels();
          const selected = await api<{ success: boolean; selected_model: string }>("/api/ollama/select", {
            method: "POST",
            body: JSON.stringify({ model }),
          });
          setOllamaModel(selected.selected_model);
          setNewOllamaModel("");
          setNotice("Modelo instalado e selecionado automaticamente.");
          break;
        }
        if (job.state === "error") {
          setNotice(job.status || "Não foi possível instalar o modelo.");
          break;
        }
      }

      if (job?.state === "running") {
        setNotice("A instalação continua em andamento.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro durante a instalação.");
    } finally {
      setSettingsBusy(false);
    }
  }

  // Carrega dados sob demanda ao abrir Configurações ou Drivers
  useEffect(() => {
    if (page !== "settings") return;
    void Promise.all([loadProviderSettings(), loadOllamaModels()]).catch((error) => {
      setNotice(error instanceof Error ? error.message : "Não foi possível carregar as configurações.");
    });
  }, [page, loadProviderSettings, loadOllamaModels]);

  useEffect(() => {
    if (page !== "drivers") return;
    void Promise.all([loadDrivers(), loadDriverUpdates()]);
  }, [page, loadDrivers, loadDriverUpdates]);

  useEffect(() => {
    if (page === "settings" && geminiConfigured) void loadGeminiModels();
    if (page === "settings" && !geminiConfigured) {
      setGeminiModels([]);
      setGeminiModelsMessage("Configure a chave Gemini para consultar os modelos.");
    }
  }, [page, geminiConfigured, loadGeminiModels]);

  async function loadConversations() {
    const data = await api<{ items: Conversation[] }>("/api/conversations");
    setConversations(data.items || []);
  }

  // Abre uma conversa e carrega mídias e propostas pendentes
  async function loadConversation(id: number, destinationPage: typeof page = "chat") {
    setActiveId(id);
    setPage(destinationPage);

    try {
      const data = await api<{
        items: (Message & {
          image_data?: string | null;
          image_mime_type?: string | null;
          video_id?: string | null;
          video_name?: string | null;
          video_mime_type?: string | null;
        })[];
      }>(`/api/conversations/${id}`);
      const loaded = data.items || [];

      const loadedWithVideos = await Promise.all(
        loaded.map(async (message) => {
          if (!message.video_id) return message;
          try {
            const response = await fetch(`${API}/api/video-preview/${message.video_id}`, {
              headers: { "X-Profile": profile },
            });
            if (!response.ok) return message;
            const videoBlob = await response.blob();
            return {
              ...message,
              videoId: message.video_id,
              videoName: message.video_name || undefined,
              videoMimeType: message.video_mime_type || undefined,
              videoPreview: URL.createObjectURL(videoBlob),
            };
          } catch {
            return message;
          }
        })
      );

      const pending = await api<{ items: Proposal[] }>(`/api/agent/pending?conversation_id=${id}`);
      const grouped = new Map<number, Proposal[]>();
      (pending.items || []).forEach((proposal) => {
        const source = (proposal as Proposal & { source_message_id?: number }).source_message_id;
        const target = source ? loaded.findIndex((item) => item.id === source) : loaded.length - 1;
        const index = Math.max(0, target >= 0 && loaded[target + 1]?.role === "assistant" ? target + 1 : target);
        grouped.set(index, [...(grouped.get(index) || []), proposal]);
      });

      setMessages(
        loadedWithVideos.map((message, index) => ({
          ...message,
          imagePreview:
            message.image_data && message.image_mime_type
              ? `data:${message.image_mime_type};base64,${message.image_data}`
              : message.imagePreview,
          proposals: grouped.get(index) || [],
        }))
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao abrir conversa.");
    }
  }

  // Sincroniza status online, conversas, memórias, arquivos e modelos ativos
  const loadData = useCallback(async () => {
    try {
      const [health, conversationData, memoryData, fileData] = await Promise.all([
        api<HealthResponse>("/api/health"),
        api<{ items: Conversation[] }>("/api/conversations"),
        api<MemoryResponse>("/api/memories"),
        api<FileResponse>(`/api/files?path=${encodeURIComponent(currentFolder || ".")}`),
      ]);

      setOnline(health.status === "online");
      setConversations(conversationData.items || []);
      setMemories(memoryData.items || []);
      setFiles(fileData.items || []);
      setWorkspace(fileData.workspace || "");
      if (!currentFolder) {
        setCurrentFolder(fileData.workspace || "");
        setFolderRoot(fileData.workspace || "");
      }
      setNotice("");

      // Atualiza nomes dos modelos exibidos na barra superior e lateral
      void loadProviderSettings().catch(() => {});
      void loadOllamaModels().catch(() => {});
    } catch (error) {
      setOnline(false);
      setNotice(error instanceof Error ? error.message : "Backend desconectado.");
    }
  }, [api, currentFolder, loadOllamaModels, loadProviderSettings]);

  // Navega entre pastas autorizadas e abre pré-visualização de arquivos
  async function loadFolder(path: string) {
    if (!path) return;
    setFolderLoading(true);
    try {
      const data = await api<FileResponse>(`/api/files?path=${encodeURIComponent(path)}`);
      setFiles(data.items || []);
      setCurrentFolder(data.current_path || path);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível abrir a pasta.");
    } finally {
      setFolderLoading(false);
    }
  }

  async function openFilePreview(path: string) {
    setPreviewFile(path);
    setPreviewContent(null);
    setPreviewImageUrl(null);
    setPreviewLoading(true);

    const extension = path.split(".").pop()?.toLowerCase() ?? "";
    if (["png", "jpg", "jpeg", "webp"].includes(extension)) {
      setPreviewImageUrl(`${API}/api/image-preview?path=${encodeURIComponent(path)}`);
      setNotice("");
      setPreviewLoading(false);
      return;
    }

    try {
      const data = await api<{ path: string; content: string }>(`/api/file-preview?path=${encodeURIComponent(path)}`);
      setPreviewContent(data.content);
      setNotice("");
    } catch (error) {
      setPreviewFile(null);
      setNotice(error instanceof Error ? error.message : "Não foi possível visualizar o arquivo.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function chooseFolder() {
    try {
      const bridge = window.pywebview?.api;
      if (!bridge) {
        setNotice("O seletor de pastas está disponível ao abrir a NOVA pelo aplicativo desktop.");
        return;
      }
      const selected = await bridge.select_folder();
      if (selected?.path) {
        setFolderRoot(selected.path);
        await loadFolder(selected.path);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível selecionar a pasta.");
    }
  }

  async function returnToFolderRoot() {
    if (folderRoot) await loadFolder(folderRoot);
  }

  async function returnToWorkspace() {
    setFolderRoot(workspace);
    await loadFolder(workspace);
  }

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => void loadData(), 12000);
    return () => window.clearInterval(timer);
  }, [profile, currentFolder, loadData]);

  // Monitoramento de hardware em tempo real (CPU, RAM, Disco, GPU, Temperatura)
  const loadSystem = useCallback(async () => {
    try {
      const data = await api<SystemInfo>("/api/system");
      setSystem(data);
    } catch {
      // Mantém a última leitura válida em caso de oscilação
    }
  }, [api]);

  useEffect(() => {
    void loadSystem();
    const timer = window.setInterval(() => void loadSystem(), 3000);
    return () => window.clearInterval(timer);
  }, [profile, loadSystem]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Cria, exclui e renomeia conversas no histórico
  async function newConversation() {
    try {
      const data = await api<{ id: number; title: string }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ title: "Nova conversa" }),
      });
      setActiveId(data.id);
      setMessages([]);
      setPage("chat");
      await loadConversations();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível criar a conversa.");
    }
  }

  async function deleteConversation(id: number) {
    try {
      await api(`/api/conversations/${id}`, { method: "DELETE" });
      setConversations((current) => current.filter((item) => item.id !== id));
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      setDeleteId(null);
      await loadConversations();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao excluir conversa.");
    }
  }

  async function renameConversation(id: number) {
    if (!renameValue.trim()) return;
    try {
      await api(`/api/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: renameValue.trim() }),
      });
      setRenamingId(null);
      await loadConversations();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao renomear conversa.");
    }
  }

  // Detecta se a mensagem pede ações no computador/arquivos/aplicativos
  function isComputerFileTask(text: string): boolean {
    const normalized = text.trim().toLocaleLowerCase("pt-BR");

    if (/^(como|qual|quais|por que|porque|o que|me explica|me ensina|explique|ensine|gostaria de saber|pode me explicar)\b/.test(normalized)) {
      return false;
    }

    const appAction = /\b(pesquise|pesquisar|procure|buscar|busque|instale|instalar|desinstale|desinstalar|confirmo|autorizo|confirmar|autorizada|prossiga)\b/.test(normalized);
    const appTarget =
      /\b(aplicativo|aplicativos|programa|programas|software|firefox|steam|chrome|vlc|discord|winget|[a-z0-9_-]+\.[a-z0-9._+-]+)\b/.test(normalized) ||
      /\b(?:pesquise|pesquisar|procure|buscar|busque|instale|instalar|desinstale|desinstalar)\s+(?:(?:o|a|um|uma|do|da|de|dos|das)\s+)*(?!para\b|por\b|no\b|na\b|me\b|mim\b|meu\b|minha\b)[a-z0-9][a-z0-9._+-]*/.test(normalized);

    if (appAction && appTarget) return true;

    const action = /\b(crie|criar|cria|edite|editar|edita|altere|alterar|modifique|modificar|salve|salvar|exclua|excluir|apague|apagar|delete|deletar|renomeie|renomear|mova|mover|transfira|transferir|copie|copiar|baixe|baixar|download|organize|organizar|liste|listar|abra|abrir|leia|ler)\b/.test(normalized);
    const target =
      /\b(arquivo|arquivos|pasta|pastas|diretório|diretorio|documento|documentos|texto|txt|pdf|docx|xlsx|csv|imagem|imagens|foto|fotos|planilha|relatório|relatorio|código|codigo|projeto|download)\b/.test(normalized) ||
      /\b[\w.-]+\.(txt|pdf|docx|xlsx|csv|json|html|css|js|ts|tsx|py|zip|png|jpg)\b/i.test(normalized) ||
      /https?:\/\//i.test(normalized);

    return action && target;
  }

  // Envia mensagem de conversa ou aciona o agente de tarefas
  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();

    const text = chatInput.trim() || (selectedImage ? "Analise esta imagem." : selectedVideo ? "Analise este vídeo." : "");
    if (!text || loading) return;

    if (!selectedImage && !selectedVideo && isComputerFileTask(text)) {
      await sendAgentTask(event);
      return;
    }

    const imageFile = selectedImage;
    const imagePreview = chatImagePreview;
    const videoFile = selectedVideo;
    const videoPreview = chatVideoPreview;

    try {
      let imageData: string | undefined;
      if (imageFile) {
        imageData = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
          reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
          reader.readAsDataURL(imageFile);
        });
      }

      let uploadedVideo: { video_id: string; video_name: string; video_mime_type: string } | null = null;
      if (videoFile) {
        const formData = new FormData();
        formData.append("file", videoFile);
        uploadedVideo = await api<{ video_id: string; video_name: string; video_mime_type: string }>("/api/video-upload", {
          method: "POST",
          body: formData,
        });
      }

      let conversationId = activeId;
      if (!conversationId) {
        const created = await api<{ id: number }>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ title: text.slice(0, 55) }),
        });
        conversationId = created.id;
        setActiveId(conversationId);
      }

      const userMessage: Message = {
        role: "user",
        content: text,
        ...(imagePreview ? { imagePreview } : {}),
        ...(uploadedVideo
          ? {
              videoId: uploadedVideo.video_id,
              videoName: uploadedVideo.video_name,
              videoMimeType: uploadedVideo.video_mime_type,
              ...(videoPreview ? { videoPreview } : {}),
            }
          : {}),
      };

      const updated = [...messages, userMessage];
      setMessages(updated);
      setChatInput("");
      setComposerOptionsOpen(false);
      setLoading(true);

      if (page === "chat") {
        const data = await api<ChatResponse>("/api/chat", {
          method: "POST",
          body: JSON.stringify({
            message: text,
            history: updated.slice(-13, -1),
            provider,
            conversation_id: conversationId,
            ...(imageData ? { image_data: imageData, image_mime_type: imageFile?.type } : {}),
            ...(uploadedVideo
              ? {
                  video_id: uploadedVideo.video_id,
                  video_name: uploadedVideo.video_name,
                  video_mime_type: uploadedVideo.video_mime_type,
                }
              : {}),
          }),
        });

        const pending = await api<{ items: (Proposal & { source_message_id?: number })[] }>(
          `/api/agent/pending?conversation_id=${conversationId}`
        );
        const messageProposals = (pending.items || []).filter(
          (item) => item.source_message_id === data.user_message_id
        );

        setMessages((current) => [
          ...current.slice(0, -1),
          { ...current[current.length - 1], id: data.user_message_id },
          {
            role: "assistant",
            content: data.answer,
            provider: data.provider,
            id: data.assistant_message_id,
            proposals: messageProposals,
          },
        ]);

        setSelectedImage(null);
        setChatImagePreview(null);
        setSelectedVideo(null);
        setChatVideoPreview(null);
      }

      await loadConversations();
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: error instanceof Error ? error.message : "Não foi possível processar a mensagem.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  // Cria plano de ação para aprovação antes de qualquer alteração no sistema
  async function sendAgentTask(
    event?: FormEvent,
    taskText?: string,
    appRequest?: { source: string; app_operation: string; package_id: string; app_name: string }
  ) {
    event?.preventDefault();
    const text = (taskText ?? chatInput).trim();
    if (!text || loading) return;

    let conversationId = activeId;
    try {
      if (!conversationId) {
        const created = await api<{ id: number }>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ title: text.slice(0, 55) }),
        });
        conversationId = created.id;
        setActiveId(conversationId);
      }

      setMessages((current) => [...current, { role: "user", content: text }]);
      setChatInput("");
      setLoading(true);

      const data = await api<PlanResponse>("/api/agent/plan", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          conversation_id: conversationId,
          current_folder: currentFolder || workspace,
          provider,
          ...(appRequest ?? {}),
        }),
      });

      setMessages((current) => [
        ...current.slice(0, -1),
        { ...current[current.length - 1], id: data.user_message_id },
        {
          role: "assistant",
          content: data.summary || "Plano preparado.",
          proposals: data.proposals || [],
          id: data.assistant_message_id,
          provider: data.provider,
        },
      ]);

      await loadConversations();
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: error instanceof Error ? error.message : "Erro ao planejar tarefa.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  // Consulta aplicativos instalados e pesquisa pacotes no catálogo WinGet
  async function loadInstalledApps() {
    setAppsLoading(true);
    setAppsMessage("");
    try {
      const result = await api<InstalledAppsResponse>("/api/apps/installed");
      setInstalledApps(result.apps || []);
      setAppsMessage(`${result.count ?? result.apps.length} aplicativo(s) instalado(s).`);
    } catch (error) {
      setAppsMessage(error instanceof Error ? error.message : "Erro ao consultar aplicativos.");
    } finally {
      setAppsLoading(false);
    }
  }

  async function searchAvailableApps() {
    const query = appSearchQuery.trim();
    if (!query || appsLoading) return;

    setAppsLoading(true);
    setAppsMessage("");
    try {
      let conversationId = activeId;
      if (conversationId === null) {
        const created = await api<{ id: number }>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ title: "Pesquisa de aplicativos" }),
        });
        conversationId = created.id;
        setActiveId(conversationId);
      }

      const result = await api<AppsSearchResponse>(
        `/api/apps/search?q=${encodeURIComponent(query)}&conversation_id=${conversationId}`
      );
      setAppSearchResults(result.apps || []);
      setAppsMessage(`${result.count ?? result.apps.length} resultado(s) encontrado(s).`);
    } catch (error) {
      setAppsMessage(error instanceof Error ? error.message : "Erro ao pesquisar aplicativos.");
    } finally {
      setAppsLoading(false);
    }
  }

  // Redimensiona a quantidade de arquivos selecionados na proposta de limpeza
  async function resizeCleanupProposal(proposal: Proposal) {
    const maxFiles = Number(cleanupFileLimits[proposal.id] ?? "100");
    if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 1000) {
      setNotice("Informe uma quantidade inteira entre 1 e 1000.");
      return;
    }

    setBusyAction(proposal.id);
    try {
      const result = await api<{ arguments: Record<string, unknown> }>(
        `/api/agent/cleanup-resize/${proposal.id}`,
        { method: "POST", body: JSON.stringify({ max_files: maxFiles }) }
      );

      setMessages((current) =>
        current.map((message) => ({
          ...message,
          proposals: message.proposals?.map((item) =>
            item.id === proposal.id ? { ...item, arguments: result.arguments } : item
          ),
        }))
      );
      setNotice("Seleção atualizada. Nenhum arquivo foi removido.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao atualizar a seleção.");
    } finally {
      setBusyAction(null);
    }
  }

  // Executa ação após aprovação explícita do usuário
  async function approveAction(proposal: Proposal) {
    setBusyAction(proposal.id);
    try {
      const result = await api<ActionResponse>(`/api/agent/execute/${proposal.id}`, {
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      });

      const validatesOperation = ["uninstall_app", "install_driver_update"].includes(proposal.action);
      const operationSucceeded =
        !validatesOperation || (result.success !== false && result.result.success !== false);

      setMessages((current): Message[] => [
        ...current.map((message) => ({
          ...message,
          proposals: message.proposals?.filter((item) => item.id !== proposal.id),
        })),
        {
          role: "assistant",
          content: `${operationSucceeded ? "Ação concluída" : "Ação não concluída"}: ${actionNames[proposal.action] || proposal.action}\n\nResultado:\n${actionResultMessage(proposal.action, result.result)}`,
        },
      ]);

      setNotice(
        operationSucceeded
          ? "Ação executada com sucesso."
          : proposal.action === "install_driver_update"
            ? "A instalação do driver não foi confirmada pelo sistema."
            : proposal.action === "uninstall_app"
              ? "A desinstalação não foi confirmada pelo sistema."
              : "A ação não foi concluída pelo sistema."
      );
      await loadData();
    } catch (error) {
      setMessages((current) => [
        ...current.map((message) => ({
          ...message,
          proposals: message.proposals?.filter((item) => item.id !== proposal.id),
        })),
        {
          role: "assistant",
          content: `A ação falhou e não foi concluída. ${error instanceof Error ? error.message : "Prepare uma nova proposta."}`,
        },
      ]);
      setNotice(error instanceof Error ? error.message : "Erro ao executar ação.");
    } finally {
      setBusyAction(null);
    }
  }

  // Recusa proposta do agente ou edita e reenvia mensagem anterior
  async function cancelAction(proposal: Proposal) {
    try {
      await api(`/api/agent/cancel/${proposal.id}`, { method: "POST" });
      setMessages((current): Message[] => [
        ...current.map((message) => ({
          ...message,
          proposals: message.proposals?.filter((item) => item.id !== proposal.id),
        })),
        {
          role: "assistant",
          content: "Ação recusada. Nenhuma alteração foi realizada por essa solicitação.",
        },
      ]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao recusar ação.");
    }
  }

  async function saveEditedMessage(message: Message) {
    if (message.id == null || activeId == null || !editingText.trim()) return;
    setLoading(true);
    try {
      await api(`/api/conversations/${activeId}/edit`, {
        method: "POST",
        body: JSON.stringify({ message_id: message.id, content: editingText.trim(), provider }),
      });
      setEditingIndex(null);
      setEditingText("");
      await loadConversation(activeId);
      await loadConversations();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível reenviar a mensagem.");
    } finally {
      setLoading(false);
    }
  }

  // Adiciona ou remove itens da memória persistente
  async function addMemory(event: FormEvent) {
    event.preventDefault();
    if (!memoryContent.trim()) return;
    try {
      await api("/api/memories", {
        method: "POST",
        body: JSON.stringify({ category: memoryCategory, content: memoryContent }),
      });
      setMemoryContent("");
      await loadData();
      setNotice("Memória salva.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao salvar memória.");
    }
  }

  async function removeMemory(id: number) {
    try {
      await api(`/api/memories/${id}`, { method: "DELETE" });
      await loadData();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Erro ao apagar memória.");
    }
  }

  function formatBytes(size?: number | null) {
    if (size == null) return "—";
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  // Copia o resumo completo de hardware da Central do Windows
  function copyHardwareSummary() {
    if (!system) return;
    const summary = [
      `Computador: ${system.computer} (${system.operating_system})`,
      `Processador: ${system.processor} (${system.cpu_physical_cores ?? system.cpu_cores} núcleos / ${system.cpu_logical_cores ?? system.cpu_cores} threads)`,
      `Memória RAM: ${system.ram_used_gb} GB / ${system.ram_total_gb} GB (${system.ram_percent}%)`,
      `Armazenamento: ${system.disk_free_gb} GB livres de ${system.disk_total_gb} GB`,
      `GPU: ${system.gpu_name || "Não identificada"}`,
      `Placa-mãe: ${system.motherboard_manufacturer || ""} ${system.motherboard_model || ""}`.trim(),
    ].join("\n");

    if (navigator.clipboard) {
      void navigator.clipboard.writeText(summary).then(() => {
        setNotice("Informações do computador copiadas para a área de transferência.");
      });
    }
  }

  // Filtra e ordena arquivos e drivers exibidos nas listas
  const visibleFiles = useMemo(() => {
    const search = fileSearch.trim().toLocaleLowerCase("pt-BR");
    return [...files]
      .filter((file) => {
        const matchesSearch = file.name.toLocaleLowerCase("pt-BR").includes(search);
        const matchesType = fileTypeFilter === "all" || file.type === fileTypeFilter;
        return matchesSearch && matchesType;
      })
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
        if (fileSort === "name-asc") return a.name.localeCompare(b.name, "pt-BR");
        if (fileSort === "name-desc") return b.name.localeCompare(a.name, "pt-BR");
        if (fileSort === "size-asc") return (a.size ?? 0) - (b.size ?? 0);
        return (b.size ?? 0) - (a.size ?? 0);
      });
  }, [files, fileSearch, fileTypeFilter, fileSort]);

  const filteredDrivers = useMemo(() => {
    const search = driverSearch.trim().toLocaleLowerCase("pt-BR");
    return drivers.filter((driver) => {
      const searchable = [
        driver.name,
        driver.manufacturer,
        driver.provider,
        driver.version,
        driver.class,
        driver.record_type,
        driver.problem,
        driver.device_id,
        driver.inf,
      ]
        .join(" ")
        .toLocaleLowerCase("pt-BR");

      const matchesSearch = !search || searchable.includes(search);
      const matchesManufacturer = driverManufacturerFilter === "all" || driver.manufacturer === driverManufacturerFilter;
      const matchesStatus =
        driverStatusFilter === "all" ||
        (driverStatusFilter === "problem"
          ? driver.problem_code !== null && driver.problem_code !== 0
          : driver.status.toLowerCase() === driverStatusFilter.toLowerCase());
      const matchesRecordType = driverRecordTypeFilter === "all" || driver.record_type === driverRecordTypeFilter;

      return matchesSearch && matchesManufacturer && matchesStatus && matchesRecordType;
    });
  }, [drivers, driverSearch, driverManufacturerFilter, driverStatusFilter, driverRecordTypeFilter]);

  // Cálculos auxiliares para exibição de disco e modelo ativo
  const diskUsedGb = system ? Math.max(0, +(system.disk_total_gb - system.disk_free_gb).toFixed(2)) : 0;
  const diskUsedPercent = system && system.disk_total_gb > 0 ? Math.round((diskUsedGb / system.disk_total_gb) * 100) : 0;
  const activeModelLabel =
    provider === "local"
      ? `${ollamaModel} (Ollama)`
      : provider === "cloud"
        ? `${geminiModel} (Gemini)`
        : `Automático · Gemini prioritário (Ollama: ${ollamaModel})`;

  const submit = page === "chat" ? sendMessage : sendAgentTask;

  return (
    <div className="nova-app">
      {/* Barra lateral de navegação e status do sistema */}
      {sidebarOpen && (
        <aside className="nova-sidebar">
          {/* Identidade da NOVA AI */}
          <div className="nova-brand">
            <div className="nova-brand-logo">
              <Bot size={20} color="#ffffff" />
            </div>
            <div>
              <div className="nova-brand-title">NOVA AI</div>
              <div className="nova-brand-sub">Assistente pessoal</div>
            </div>
            <button
              className="nova-btn"
              style={{ marginLeft: "auto", padding: 6, background: "transparent", border: 0 }}
              onClick={() => setSidebarOpen(false)}
              title="Recolher barra lateral"
            >
              <PanelLeftClose size={16} />
            </button>
          </div>

          {/* Botão principal de nova conversa */}
          <button className="nova-new-chat-btn" onClick={newConversation}>
            <Plus size={16} /> Nova conversa
          </button>

          {/* Seção de histórico de conversas */}
          <div className="nova-side-label">Conversas</div>
          <div className="nova-history-header">
            <History size={15} style={{ marginTop: 2, flexShrink: 0 }} />
            <div>
              <div style={{ color: "#e4e6f0", fontWeight: 500 }}>Histórico</div>
              {conversations.length === 0 && (
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Nenhuma conversa recente</div>
              )}
            </div>
          </div>

          {conversations.length > 0 && (
            <div className="nova-history-list">
              {conversations.map((conversation) => (
                <div
                  key={conversation.id}
                  style={{
                    background: activeId === conversation.id ? "#1f2233" : "transparent",
                    borderRadius: 8,
                    padding: "5px 6px",
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    border: activeId === conversation.id ? "1px solid #30344b" : "1px solid transparent",
                  }}
                >
                  {renamingId === conversation.id ? (
                    <form
                      style={{ display: "flex", flex: 1, gap: 4 }}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void renameConversation(conversation.id);
                      }}
                    >
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(event) => setRenameValue(event.target.value)}
                        className="nova-input"
                        style={{ padding: "5px 8px", fontSize: 12 }}
                      />
                      <button className="nova-btn" style={{ padding: 5 }} type="submit">
                        <Check size={13} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        onClick={() => void loadConversation(conversation.id)}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          border: 0,
                          background: "transparent",
                          color: activeId === conversation.id ? "#fff" : "#b4b9cc",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          textAlign: "left",
                          padding: 3,
                        }}
                      >
                        <MessageSquare size={14} style={{ flexShrink: 0 }} />
                        <span
                          style={{
                            overflow: "hidden",
                            whiteSpace: "nowrap",
                            textOverflow: "ellipsis",
                            fontSize: 12.5,
                          }}
                        >
                          {conversation.title}
                        </span>
                      </button>
                      <button
                        title="Renomear conversa"
                        onClick={() => {
                          setRenamingId(conversation.id);
                          setRenameValue(conversation.title);
                        }}
                        style={{ border: 0, background: "transparent", padding: 4, color: "#7c8299" }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        title="Excluir conversa"
                        onClick={() => setDeleteId(conversation.id)}
                        style={{ border: 0, background: "transparent", padding: 4, color: "#7c8299" }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Confirmação de exclusão de conversa */}
          {deleteId !== null && (
            <div className="nova-card" style={{ borderColor: "#8b414b", padding: 10, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: 12 }}>Excluir esta conversa?</strong>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  className="nova-btn"
                  style={{ background: "#8b303e", borderColor: "#8b303e", flex: 1 }}
                  onClick={() => void deleteConversation(deleteId)}
                >
                  Excluir
                </button>
                <button className="nova-btn" style={{ flex: 1 }} onClick={() => setDeleteId(null)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* Ferramentas do sistema Windows */}
          <div className="nova-side-label">Ferramentas do sistema</div>
          <nav className="nova-nav-group">
            <button
              className={`nova-nav-item ${page === "files" ? "active" : ""}`}
              onClick={() => setPage("files")}
            >
              <Folder size={16} />
              <span>Arquivos</span>
              {page === "files" && <span className="nova-nav-dot" />}
            </button>

            <button
              className={`nova-nav-item ${page === "windows" ? "active" : ""}`}
              onClick={() => setPage("windows")}
            >
              <Monitor size={16} />
              <span>Central do Windows</span>
              {page === "windows" && <span className="nova-nav-dot" />}
            </button>

            <button
              className={`nova-nav-item ${page === "cleanup" ? "active" : ""}`}
              onClick={() => {
                if (activeId !== null) {
                  void loadConversation(activeId, "cleanup");
                } else {
                  setPage("cleanup");
                }
              }}
            >
              <Sparkles size={16} />
              <span>Central de Limpeza</span>
              {page === "cleanup" && <span className="nova-nav-dot" />}
            </button>

            <button
              className={`nova-nav-item ${page === "apps" ? "active" : ""}`}
              onClick={() => {
                setPage("apps");
                void loadInstalledApps();
              }}
            >
              <LayoutGrid size={16} />
              <span>Aplicativos</span>
              {page === "apps" && <span className="nova-nav-dot" />}
            </button>

            <button
              className={`nova-nav-item ${page === "drivers" ? "active" : ""}`}
              onClick={() => setPage("drivers")}
            >
              <Cpu size={16} />
              <span>Central de Drivers</span>
              {page === "drivers" && <span className="nova-nav-dot" />}
            </button>
          </nav>

          {/* Seção de Memória e Configurações */}
          <div className="nova-side-label">Sistema &amp; IA</div>
          <nav className="nova-nav-group">
            <button
              className={`nova-nav-item ${page === "memory" ? "active" : ""}`}
              onClick={() => setPage("memory")}
            >
              <Brain size={16} />
              <span>Memória</span>
              {page === "memory" && <span className="nova-nav-dot" />}
            </button>

            <button
              className={`nova-nav-item ${page === "settings" ? "active" : ""}`}
              onClick={() => setPage("settings")}
            >
              <Settings size={16} />
              <span>Configurações</span>
              {page === "settings" && <span className="nova-nav-dot" />}
            </button>
          </nav>

          {/* Cartão inferior de status e telemetria */}
          <div className="nova-sidebar-status">
            <div className={`nova-status-line ${online ? "" : "offline"}`}>
              <span className={online ? "nova-dot-green" : "nova-dot-red"} />
              <span>{online ? "Sistema conectado" : "Sistema desconectado"}</span>
            </div>
            <div>Modelo: {activeModelLabel}</div>
            <div>
              CPU: {system ? `${Math.round(system.cpu_usage)}%` : "—"} | RAM:{" "}
              {system ? `${Math.round(system.ram_percent)}%` : "—"}
            </div>
          </div>
        </aside>
      )}

      {/* Área principal de conteúdo */}
      <main className="nova-main">
        {/* Barra superior com título, seletor de modelo e status online */}
        <header className="nova-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {!sidebarOpen && (
              <button
                className="nova-btn"
                style={{ background: "transparent", border: 0, padding: 6 }}
                onClick={() => setSidebarOpen(true)}
                title="Expandir barra lateral"
              >
                <PanelLeftOpen size={18} />
              </button>
            )}
            <div>
              <strong style={{ fontSize: 13.5, display: "block" }}>
                {page === "chat"
                  ? "NOVA AI"
                  : page === "files"
                    ? "Arquivos"
                    : page === "memory"
                      ? "Memória"
                      : page === "drivers"
                        ? "Central de Drivers"
                        : page === "windows"
                          ? "NOVA AI"
                          : page === "apps"
                            ? "Central de Aplicativos"
                            : page === "cleanup"
                              ? "Central de Limpeza"
                              : "Configurações"}
              </strong>
              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                {page === "chat"
                  ? "Seu espaço de conversa"
                  : page === "windows"
                    ? "Central do Windows"
                    : page === "drivers"
                      ? "Consulte drivers instalados e atualizações disponíveis"
                      : page === "cleanup"
                        ? "Analise arquivos temporários e revise propostas de limpeza"
                        : "Gerencie seu assistente"}
              </span>
            </div>
          </div>

          {/* Seletor rápido de modelo/provedor no centro */}
          <div className="nova-model-pill">
            <Zap size={14} color="#f59e0b" />
            <span style={{ color: "var(--text-secondary)" }}>Modelo:</span>
            <select
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
              aria-label="Selecionar provedor de IA"
            >
              <option value="hybrid">Automático (Gemini primeiro)</option>
              <option value="local">{ollamaModel} (Ollama)</option>
              <option value="cloud">{geminiModel} (Gemini)</option>
            </select>
          </div>

          {/* Acesso permanente à Central de Ajuda */}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              className="nova-btn nova-help-trigger"
              onClick={() => setHelpOpen(true)}
              title="Central de Ajuda"
              aria-label="Abrir Central de Ajuda"
            >
              <CircleHelp size={17} />
              <span>Ajuda</span>
            </button>
          </div>

          {/* Status de conexão à direita */}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: online ? "var(--status-green)" : "var(--status-red)",
              }}
            >
              <span className={online ? "nova-dot-green" : "nova-dot-red"} />
              {online ? "Online" : "Offline"}
            </span>
            <button
              className="nova-btn"
              style={{ padding: 7, background: "transparent", border: 0 }}
              title="Atualizar dados"
              onClick={() => {
                void loadData();
                void loadSystem();
              }}
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </header>

        {/* Banner de avisos e notificações */}
        {notice && (
          <div
            style={{
              margin: "12px auto 0",
              maxWidth: 850,
              width: "calc(100% - 32px)",
              padding: "10px 14px",
              background: "#201e36",
              border: "1px solid #4d4385",
              borderRadius: 10,
              fontSize: 12,
              color: "#ded8ff",
            }}
          >
            {notice}
            <button
              onClick={() => setNotice("")}
              style={{ float: "right", background: "transparent", border: 0, color: "#fff" }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* ================= TELA: ESPAÇO DE CONVERSA (CHAT) ================= */}
        {page === "chat" && (
          <>
            <div style={{ flex: 1, overflowY: "auto", padding: "24px 18px 16px" }}>
              <div style={{ maxWidth: 820, margin: "0 auto", display: "flex", flexDirection: "column", gap: 22 }}>
                {/* Tela inicial vazia com cards e atalhos rápidos */}
                {messages.length === 0 && (
                  <div className="nova-chat-hero">
                    <div className="nova-hero-badge">
                      <Sparkles size={27} color="#ffffff" />
                    </div>
                    <h1 className="nova-hero-title">Olá! Como posso ajudar você hoje?</h1>
                    <p className="nova-hero-sub">
                      Converse comigo, envie arquivos ou use as ferramentas do sistema para automatizar tarefas.
                    </p>

                    {/* Grade 2x2 de sugestões principais */}
                    <div className="nova-prompt-grid">
                      {[
                        {
                          title: "Organizar arquivos",
                          desc: "Organizar e agrupar Área de Trabalho e Downloads",
                          tag: "Sistema",
                          prompt: "Organize e agrupe os arquivos da minha Área de Trabalho e Downloads.",
                          icon: Folder,
                          featured: true,
                        },
                        {
                          title: "Criar um documento",
                          desc: "Gerar relatórios, planilhas, PDFs ou anotações",
                          tag: "Documentos",
                          prompt: "Crie um documento organizado com minhas anotações e checklist.",
                          icon: FileText,
                          featured: false,
                        },
                        {
                          title: "Tirar uma dúvida",
                          desc: "Explicar redes, códigos, conceitos ou analisar dados",
                          tag: "IA",
                          prompt: "Explique como funciona uma rede local e como diagnosticar lentidão.",
                          icon: Sparkles,
                          featured: false,
                        },
                        {
                          title: "Planejar uma tarefa",
                          desc: "Criar passo a passo, checklists e automatizar rotinas",
                          tag: "Automação",
                          prompt: "Crie um passo a passo para otimizar e manter meu Windows limpo.",
                          icon: CheckCircle2,
                          featured: false,
                        },
                      ].map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.title}
                            className={`nova-prompt-card ${item.featured ? "featured" : ""}`}
                            onClick={() => {
                              setChatInput(item.prompt);
                              textareaRef.current?.focus();
                            }}
                          >
                            <div className="nova-prompt-icon">
                              <Icon size={18} />
                            </div>
                            <div>
                              <strong style={{ fontSize: 13.5, color: "#f3f4f8", display: "block", marginBottom: 4 }}>
                                {item.title}
                              </strong>
                              <span style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.45, display: "block" }}>
                                {item.desc}
                              </span>
                              <span className="nova-prompt-tag">{item.tag}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Linha de 4 atalhos rápidos */}
                    <div className="nova-quick-chips">
                      <button
                        className="nova-chip"
                        onClick={() => setChatInput("Organize os arquivos da minha Área de Trabalho por categoria.")}
                      >
                        <Folder size={14} color="#f59e0b" />
                        <span>Organizar Área de Trabalho</span>
                      </button>
                      <button
                        className="nova-chip"
                        onClick={() => setChatInput("Crie um relatório PDF resumindo as informações do meu sistema.")}
                      >
                        <FileText size={14} color="#f43f5e" />
                        <span>Criar relatório PDF</span>
                      </button>
                      <button
                        className="nova-chip"
                        onClick={() => setChatInput("Analise os arquivos temporários do Windows para limpeza.")}
                      >
                        <Sparkles size={14} color="#eab308" />
                        <span>Limpar arquivos temporários</span>
                      </button>
                      <button
                        className="nova-chip"
                        onClick={() => setChatInput("Monte um checklist de manutenção preventiva do Windows.")}
                      >
                        <Monitor size={14} color="#94a3b8" />
                        <span>Checklist do Windows</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Lista de mensagens da conversa */}
                {messages.map((message, index) => (
                  <div
                    key={message.id ?? index}
                    style={{
                      display: "flex",
                      gap: 12,
                      flexDirection: message.role === "user" ? "row-reverse" : "row",
                      alignItems: "flex-start",
                    }}
                  >
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        minWidth: 32,
                        borderRadius: 10,
                        display: "grid",
                        placeItems: "center",
                        background: message.role === "user" ? "#262938" : "linear-gradient(135deg, #7c6dfa, #5645d8)",
                      }}
                    >
                      {message.role === "user" ? <span style={{ fontSize: 12, fontWeight: 700 }}>U</span> : <Bot size={17} />}
                    </div>

                    <div
                      style={{
                        maxWidth: "85%",
                        minWidth: 0,
                        background: message.role === "user" ? "#1e212e" : "transparent",
                        border: message.role === "user" ? "1px solid #2e3246" : "1px solid transparent",
                        borderRadius: 14,
                        padding: message.role === "user" ? "11px 14px" : "2px 0",
                        lineHeight: 1.7,
                        fontSize: 14,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {editingIndex === index ? (
                        <div style={{ minWidth: "min(70vw, 540px)" }}>
                          <textarea
                            value={editingText}
                            onChange={(event) => setEditingText(event.target.value)}
                            rows={4}
                            className="nova-input"
                            style={{ resize: "vertical" }}
                          />
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                            <button
                              className="nova-btn"
                              disabled={loading}
                              onClick={() => {
                                setEditingIndex(null);
                                setEditingText("");
                              }}
                            >
                              Cancelar
                            </button>
                            <button
                              className="nova-btn nova-btn-primary"
                              disabled={loading || !editingText.trim()}
                              onClick={() => void saveEditedMessage(message)}
                            >
                              {loading ? "Gerando resposta..." : "Salvar e reenviar"}
                            </button>
                          </div>
                        </div>
                      ) : message.role === "assistant" ? (
                        <div className="nova-markdown">
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              pre: ({ children }) => (
                                <div style={{ position: "relative" }}>
                                  <button
                                    title="Copiar código"
                                    onClick={(event) => {
                                      const code = event.currentTarget.parentElement?.querySelector("code")?.textContent || "";
                                      if (!navigator.clipboard) {
                                        setNotice("A cópia não está disponível nesta janela.");
                                        return;
                                      }
                                      void navigator.clipboard
                                        .writeText(code)
                                        .then(() => setNotice("Código copiado."))
                                        .catch(() => setNotice("Não foi possível copiar o código."));
                                    }}
                                    className="nova-btn"
                                    style={{ position: "absolute", right: 8, top: 8, zIndex: 1, padding: "4px 8px", fontSize: 11 }}
                                  >
                                    <Copy size={12} /> Copiar
                                  </button>
                                  {children}
                                </div>
                              ),
                            }}
                          >
                            {message.content}
                          </ReactMarkdown>
                          {message.provider && (
                            <div className="nova-muted" style={{ marginTop: 6, fontSize: 11 }}>
                              Respondido por {message.provider === "cloud" ? "Gemini" : "Ollama local"}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          {message.imagePreview && (
                            <img
                              src={message.imagePreview}
                              alt="Imagem enviada"
                              style={{
                                display: "block",
                                maxWidth: "min(100%, 360px)",
                                maxHeight: 280,
                                objectFit: "contain",
                                borderRadius: 10,
                                marginBottom: 10,
                              }}
                            />
                          )}
                          {message.videoPreview && (
                            <video
                              src={message.videoPreview}
                              controls
                              preload="metadata"
                              aria-label={message.videoName || "Vídeo enviado"}
                              style={{
                                display: "block",
                                width: "min(100%, 360px)",
                                maxHeight: 280,
                                borderRadius: 10,
                                marginBottom: 10,
                                background: "#000",
                              }}
                            />
                          )}
                          <div>{message.content}</div>
                          {message.id != null && (
                            <button
                              title="Editar mensagem"
                              onClick={() => {
                                setEditingIndex(index);
                                setEditingText(message.content);
                              }}
                              style={{ border: 0, background: "transparent", padding: 4, marginTop: 6, color: "#9aa0b4" }}
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                        </>
                      )}

                      {/* Cartões de aprovação de ações propostas pelo agente */}
                      {message.proposals?.map((proposal) => (
                        <div
                          key={proposal.id}
                          className="nova-card"
                          style={{ marginTop: 14, width: "min(100%, 520px)", borderColor: "#5b4ce6" }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                            <ShieldCheck size={18} color="#9d8fff" />
                            <strong style={{ fontSize: 13 }}>Autorização necessária</strong>
                            <span className="nova-muted" style={{ marginLeft: "auto" }}>
                              #{proposal.id}
                            </span>
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                            {actionNames[proposal.action] || proposal.action}
                          </div>
                          <div
                            style={{
                              background: "#101219",
                              border: "1px solid #2b2f40",
                              borderRadius: 8,
                              padding: 10,
                              color: "#c8cde0",
                              fontSize: 12,
                              whiteSpace: "pre-wrap",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {String(
                              proposal.arguments.query ||
                                proposal.arguments.package_id ||
                                proposal.arguments.path ||
                                proposal.arguments.destination ||
                                proposal.arguments.source ||
                                proposal.arguments.cwd ||
                                (Array.isArray(proposal.arguments.command) ? proposal.arguments.command.join(" ") : "Ação solicitada")
                            )}
                          </div>

                          {proposal.action === "cleanup_temp_files" && (
                            <div className="nova-card" style={{ marginTop: 9, padding: 10 }}>
                              <div style={{ fontSize: 12 }}>
                                Arquivos selecionados:{" "}
                                {typeof proposal.arguments.total_files === "number" ? proposal.arguments.total_files : "—"}
                              </div>
                              <div style={{ fontSize: 12, marginTop: 4 }}>
                                Espaço estimado:{" "}
                                {typeof proposal.arguments.total_size_bytes === "number"
                                  ? formatBytes(proposal.arguments.total_size_bytes)
                                  : "—"}
                              </div>
                              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
                                <label htmlFor={`cleanup-limit-${proposal.id}`} style={{ fontSize: 12 }}>
                                  Quantidade máxima:
                                </label>
                                <input
                                  id={`cleanup-limit-${proposal.id}`}
                                  type="number"
                                  min={1}
                                  max={1000}
                                  step={1}
                                  value={cleanupFileLimits[proposal.id] ?? "100"}
                                  onChange={(event) =>
                                    setCleanupFileLimits((current) => ({
                                      ...current,
                                      [proposal.id]: event.target.value,
                                    }))
                                  }
                                  disabled={busyAction !== null}
                                  className="nova-input"
                                  style={{ width: 95, padding: "6px 8px" }}
                                />
                                <button
                                  type="button"
                                  className="nova-btn"
                                  disabled={busyAction !== null}
                                  onClick={() => void resizeCleanupProposal(proposal)}
                                >
                                  {busyAction === proposal.id ? "Atualizando..." : "Atualizar seleção"}
                                </button>
                              </div>
                            </div>
                          )}

                          <p className="nova-muted" style={{ lineHeight: 1.5 }}>
                            {proposal.summary || "Confira os detalhes. A ação só será realizada se você aprovar."}
                          </p>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              className="nova-btn"
                              style={{ background: "#18784f", borderColor: "#18784f", color: "#fff" }}
                              disabled={busyAction !== null}
                              onClick={() => void approveAction(proposal)}
                            >
                              <CheckCircle2 size={14} />
                              {busyAction === proposal.id ? "Executando..." : "Executar ação"}
                            </button>
                            <button
                              className="nova-btn"
                              disabled={busyAction !== null}
                              onClick={() => void cancelAction(proposal)}
                            >
                              <X size={14} /> Cancelar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {loading && (
                  <div style={{ color: "#9d8fff", fontSize: 13, paddingLeft: 44 }}>NOVA está pensando...</div>
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            {/* Caixa de composição inferior com "+ Opções" e barra "/" */}
            <div style={{ padding: "8px 18px 16px" }}>
              <form onSubmit={submit} className="nova-composer">
                {/* Inputs ocultos para anexar imagem ou vídeo */}
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: "none" }}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
                      setNotice("Formato inválido. Selecione PNG, JPEG ou WEBP.");
                      event.target.value = "";
                      return;
                    }
                    if (file.size > 5 * 1024 * 1024) {
                      setNotice("A imagem deve ter no máximo 5 MB.");
                      event.target.value = "";
                      return;
                    }
                    setNotice("");
                    setSelectedImage(file);
                    setChatImagePreview(URL.createObjectURL(file));
                    event.target.value = "";
                  }}
                />

                <input
                  ref={videoInputRef}
                  type="file"
                  accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
                  style={{ display: "none" }}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) {
                      setNotice("Formato inválido. Selecione MP4, WebM ou MOV.");
                      event.target.value = "";
                      return;
                    }
                    if (file.size > 100 * 1024 * 1024) {
                      setNotice("O vídeo deve ter no máximo 100 MB.");
                      event.target.value = "";
                      return;
                    }
                    setNotice("");
                    setSelectedVideo(file);
                    setChatVideoPreview(URL.createObjectURL(file));
                    event.target.value = "";
                  }}
                />

                {/* Barra superior do campo de mensagem: "+ Opções" e "/" */}
                <div className="nova-composer-top">
                  <button
                    type="button"
                    className="nova-options-btn"
                    onClick={() => setComposerOptionsOpen((prev) => !prev)}
                  >
                    <Plus size={14} /> Opções
                  </button>
                  <button
                    type="button"
                    className="nova-slash-btn"
                    title="Inserir comando rápido"
                    onClick={() => {
                      setChatInput((prev) => (prev.startsWith("/") ? prev : `/${prev}`));
                      textareaRef.current?.focus();
                    }}
                  >
                    /
                  </button>
                </div>

                {/* Menu rápido expandido ao clicar em "+ Opções" */}
                {composerOptionsOpen && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, paddingBottom: 8 }}>
                    <button
                      type="button"
                      className="nova-btn"
                      onClick={() => {
                        setComposerOptionsOpen(false);
                        imageInputRef.current?.click();
                      }}
                    >
                      <ImagePlus size={13} /> Enviar imagem
                    </button>
                    <button
                      type="button"
                      className="nova-btn"
                      onClick={() => {
                        setComposerOptionsOpen(false);
                        videoInputRef.current?.click();
                      }}
                    >
                      <Film size={13} /> Enviar vídeo
                    </button>
                    <button
                      type="button"
                      className="nova-btn"
                      onClick={() => {
                        setComposerOptionsOpen(false);
                        setPage("windows");
                      }}
                    >
                      <Monitor size={13} /> Central do Windows
                    </button>
                    <button
                      type="button"
                      className="nova-btn"
                      onClick={() => {
                        setComposerOptionsOpen(false);
                        setPage("files");
                      }}
                    >
                      <Folder size={13} /> Explorar arquivos
                    </button>
                  </div>
                )}

                {/* Prévia de vídeo anexado */}
                {chatVideoPreview && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 4px 10px" }}>
                    <video
                      src={chatVideoPreview}
                      controls
                      style={{ width: 140, maxHeight: 84, borderRadius: 8, background: "#000" }}
                    />
                    <span className="nova-muted" style={{ flex: 1 }}>
                      {selectedVideo?.name}
                    </span>
                    <button
                      type="button"
                      className="nova-btn"
                      style={{ padding: 6 }}
                      onClick={() => {
                        setSelectedVideo(null);
                        setChatVideoPreview(null);
                      }}
                      title="Remover vídeo"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* Prévia de imagem anexada */}
                {chatImagePreview && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 4px 10px" }}>
                    <img
                      src={chatImagePreview}
                      alt="Prévia da imagem anexada"
                      style={{ width: 68, height: 68, objectFit: "cover", borderRadius: 8, border: "1px solid #5b4ce6" }}
                    />
                    <span className="nova-muted" style={{ flex: 1 }}>
                      {selectedImage?.name}
                    </span>
                    <button
                      type="button"
                      className="nova-btn"
                      style={{ padding: 6 }}
                      onClick={() => {
                        setSelectedImage(null);
                        setChatImagePreview(null);
                      }}
                      title="Remover imagem"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* Campo de texto da mensagem */}
                <textarea
                  ref={textareaRef}
                  value={chatInput}
                  onChange={(event) => setChatInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void submit();
                    }
                  }}
                  placeholder="Envie uma mensagem para a NOVA ou peça uma tarefa..."
                  rows={2}
                  disabled={!online || loading}
                  style={{
                    width: "100%",
                    background: "transparent",
                    border: 0,
                    outline: "none",
                    resize: "none",
                    minHeight: 46,
                    maxHeight: 170,
                    padding: "4px 4px",
                    fontSize: 13.5,
                    color: "#f3f4f8",
                  }}
                />

                {/* Barra inferior com atalhos de teclado e botões de anexo/envio */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 4 }}>
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Enter para enviar &nbsp;·&nbsp; Shift + Enter para nova linha
                  </span>

                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      className="nova-btn"
                      style={{ width: 32, height: 32, padding: 0, background: "transparent", border: 0 }}
                      disabled={!online || loading}
                      onClick={() => imageInputRef.current?.click()}
                      title="Anexar arquivo ou imagem"
                    >
                      <Paperclip size={16} color="#9aa0b4" />
                    </button>
                    <button
                      type="button"
                      className="nova-btn"
                      style={{ width: 32, height: 32, padding: 0, background: "transparent", border: 0 }}
                      disabled={!online || loading}
                      onClick={() => imageInputRef.current?.click()}
                      title="Anexar imagem"
                    >
                      <ImagePlus size={16} color="#9aa0b4" />
                    </button>
                    <button
                      type="button"
                      className="nova-btn"
                      style={{ width: 32, height: 32, padding: 0, background: "transparent", border: 0 }}
                      disabled={!online || loading}
                      onClick={() => videoInputRef.current?.click()}
                      title="Anexar vídeo"
                    >
                      <Film size={16} color="#9aa0b4" />
                    </button>
                    <button
                      type="submit"
                      disabled={!online || loading || (!chatInput.trim() && !selectedImage && !selectedVideo)}
                      className="nova-btn nova-btn-primary"
                      style={{ width: 34, height: 34, padding: 0, borderRadius: 9 }}
                      title="Enviar mensagem"
                    >
                      <Send size={15} />
                    </button>
                  </div>
                </div>
              </form>

              <p style={{ fontSize: 11, color: "var(--text-muted)", textAlign: "center", margin: "8px 0 0" }}>
                A NOVA pode cometer erros. Confira informações importantes e autorize ações antes da execução.
              </p>
            </div>
          </>
        )}

        {/* ================= TELA: CENTRAL DO WINDOWS ================= */}
        {page === "windows" && (
          <div style={{ flex: 1, overflowY: "auto", padding: "22px 26px 28px" }}>
            <div className="nova-windows-wrap">
              {/* Seção 1: Visão geral do hardware em tempo real */}
              <div>
                <h2 className="nova-section-title">Visão geral do computador</h2>
                <p className="nova-muted" style={{ margin: "0 0 16px" }}>
                  Informações de hardware e status em tempo real.
                </p>

                {system ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    {/* Linha superior com 4 cartões principais */}
                    <div className="nova-hw-grid-4">
                      {/* Card Computador */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <Monitor size={18} color="#7c8aff" />
                            <span>Computador</span>
                          </div>
                          <div className="nova-hw-main">{system.computer}</div>
                          <div className="nova-hw-line">{system.operating_system}</div>
                          <div className="nova-hw-line">Status: {online ? "Ativo" : "Offline"}</div>
                        </div>
                        <div>
                          <button className="nova-btn" onClick={copyHardwareSummary}>
                            <Copy size={13} /> Copiar info
                          </button>
                        </div>
                      </div>

                      {/* Card Processador */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <Cpu size={18} color="#7c8aff" />
                            <span>Processador</span>
                          </div>
                          <div className="nova-hw-main">{system.processor}</div>
                          <div className="nova-hw-line">
                            {system.cpu_physical_cores ?? system.cpu_cores} núcleos físicos ·{" "}
                            {system.cpu_logical_cores ?? system.cpu_cores} threads lógicos
                          </div>
                          <div className="nova-hw-line">
                            Freq:{" "}
                            {system.cpu_frequency_ghz != null
                              ? `${system.cpu_frequency_ghz}${system.cpu_max_frequency_ghz != null ? ` - ${system.cpu_max_frequency_ghz}` : ""} GHz`
                              : "Indisponível"}
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <strong style={{ fontSize: 12.5 }}>Uso atual: {system.cpu_usage}%</strong>
                          {/* Gráfico ilustrativo de atividade da CPU */}
                          <svg width="64" height="18" viewBox="0 0 64 18" fill="none">
                            <path
                              d="M1 14 H22 L27 11 L31 14 H36 L40 4 L44 14 H49 L52 10 L55 14 H63"
                              stroke="#6366f1"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </div>
                      </div>

                      {/* Card Memória RAM */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <Brain size={18} color="#7c8aff" />
                            <span>Memória RAM</span>
                          </div>
                          <div className="nova-hw-main">
                            {system.ram_used_gb} GB usados de {system.ram_total_gb} GB ({system.ram_percent}%)
                          </div>
                          <div className="nova-bar-track">
                            <div
                              className="nova-bar-fill-purple"
                              style={{ width: `${Math.min(100, Math.max(0, system.ram_percent))}%` }}
                            />
                          </div>
                        </div>
                        <div>
                          <button
                            className="nova-btn"
                            onClick={() => {
                              setChatInput("Analise o uso atual de memória RAM e sugira como otimizar processos sem encerrar tarefas essenciais.");
                              setPage("chat");
                            }}
                          >
                            Otimizar RAM
                          </button>
                        </div>
                      </div>

                      {/* Card Armazenamento */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <HardDrive size={18} color="#7c8aff" />
                            <span>Armazenamento</span>
                          </div>
                          <div className="nova-hw-main">
                            {system.physical_disks?.[0]?.model || "Armazenamento Principal"}
                          </div>
                          <div className="nova-hw-line">
                            {system.disk_free_gb} GB livres de {system.disk_total_gb} GB ({diskUsedPercent}% ocupado)
                          </div>
                          <div className="nova-bar-track">
                            <div
                              className="nova-bar-fill-amber"
                              style={{ width: `${Math.min(100, Math.max(0, diskUsedPercent))}%` }}
                            />
                          </div>
                        </div>
                        <div>
                          <button
                            className="nova-btn"
                            onClick={() => {
                              setPage("cleanup");
                              if (activeId !== null) void loadConversation(activeId, "cleanup");
                            }}
                          >
                            <span>Liberar espaço</span>
                            <Zap size={13} color="#f59e0b" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Segunda linha com 3 cartões: GPU, Placa-mãe e Temperatura */}
                    <div className="nova-hw-grid-3">
                      {/* Card Placa de vídeo */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <Monitor size={18} color="#7c8aff" />
                            <span>Placa de vídeo</span>
                          </div>
                          <div className="nova-hw-main">{system.gpu_name || "Não identificada"}</div>
                          <div className="nova-hw-line">
                            Memória: {system.gpu_memory_gb != null ? `${system.gpu_memory_gb} GB` : "Não disponível"}
                          </div>
                          <div className="nova-hw-line">Driver: {system.gpu_driver_version || "Não informado"}</div>
                        </div>
                        <div>
                          <button
                            style={{
                              border: 0,
                              background: "transparent",
                              padding: 0,
                              color: "#818cf8",
                              fontSize: 12.5,
                              fontWeight: 600,
                            }}
                            onClick={() => setPage("drivers")}
                          >
                            Verificar driver
                          </button>
                        </div>
                      </div>

                      {/* Card Placa-mãe */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <Cpu size={18} color="#7c8aff" />
                            <span>Placa-mãe</span>
                          </div>
                          <div className="nova-hw-main">
                            {`${system.motherboard_manufacturer || ""} ${system.motherboard_model || ""}`.trim() ||
                              "Não identificada"}
                          </div>
                          <div className="nova-hw-line">Versão: {system.motherboard_version || "Não informada"}</div>
                        </div>
                      </div>

                      {/* Card Temperatura */}
                      <div className="nova-hw-card">
                        <div>
                          <div className="nova-hw-header" style={{ marginBottom: 10 }}>
                            <Thermometer size={18} color="#7c8aff" />
                            <span>Temperatura</span>
                          </div>
                          <div className="nova-hw-main">
                            {system.temperature_c != null || system.gpu_temperature_c != null
                              ? `${system.temperature_c != null ? `CPU: ${system.temperature_c} °C` : ""}${
                                  system.temperature_c != null && system.gpu_temperature_c != null ? " · " : ""
                                }${system.gpu_temperature_c != null ? `GPU: ${system.gpu_temperature_c} °C` : ""}`
                              : "Sensores indisponíveis"}
                          </div>
                          <div className="nova-hw-line">
                            Status: {system.temperature_c != null && system.temperature_c > 85 ? "Elevada" : "Estável / Normal"}
                          </div>
                        </div>
                        <div>
                          <span className="nova-badge-normal">
                            <Activity size={13} />
                            <span>{system.temperature_c != null && system.temperature_c > 85 ? "Atenção" : "Normal"}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="nova-muted">Informações do sistema ainda não disponíveis.</p>
                )}
              </div>

              {/* Seção 2: Grade 3x2 da Central de Ferramentas */}
              <div>
                <h2 className="nova-section-title">Central de Ferramentas</h2>
                <p className="nova-muted" style={{ margin: "0 0 16px" }}>
                  Gerencie e consulte os principais recursos do Windows. Operações que alteram o sistema exigem aprovação.
                </p>

                <div className="nova-tools-grid">
                  {/* Módulo Aplicativos */}
                  <div className="nova-tool-card">
                    <div className="nova-tool-top">
                      <div className="nova-tool-icon">
                        <LayoutGrid size={19} />
                      </div>
                      <div>
                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>Aplicativos</strong>
                        <span className="nova-muted">Pesquisar, instalar, listar e desinstalar programas.</span>
                      </div>
                    </div>
                    <div>
                      <button
                        className="nova-btn"
                        onClick={() => {
                          setPage("apps");
                          void loadInstalledApps();
                        }}
                      >
                        Gerenciar
                      </button>
                    </div>
                  </div>

                  {/* Módulo Limpeza do sistema */}
                  <div className="nova-tool-card">
                    <div className="nova-tool-top">
                      <div className="nova-tool-icon">
                        <Sparkles size={19} />
                      </div>
                      <div>
                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>Limpeza do sistema</strong>
                        <span className="nova-muted">Analisar temporários e preparar propostas de limpeza.</span>
                      </div>
                    </div>
                    <div>
                      <button
                        className="nova-btn"
                        onClick={() => {
                          setPage("cleanup");
                          if (activeId !== null) void loadConversation(activeId, "cleanup");
                        }}
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

                  {/* Módulo Diagnóstico */}
                  <div className="nova-tool-card">
                    <div className="nova-tool-top">
                      <div className="nova-tool-icon">
                        <Activity size={19} />
                      </div>
                      <div>
                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>Diagnóstico</strong>
                        <span className="nova-muted">Consultar informações e identificar possíveis problemas.</span>
                      </div>
                    </div>
                    <div>
                      <button
                        className="nova-btn"
                        onClick={() => {
                          setChatInput("Faça um diagnóstico básico do computador usando as informações disponíveis. Não altere configurações.");
                          setPage("chat");
                        }}
                      >
                        Analisar
                      </button>
                    </div>
                  </div>

                  {/* Módulo Armazenamento */}
                  <div className="nova-tool-card">
                    <div className="nova-tool-top">
                      <div className="nova-tool-icon">
                        <HardDrive size={19} />
                      </div>
                      <div>
                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>Armazenamento</strong>
                        <span className="nova-muted">Consultar capacidade e gerenciar espaço disponível.</span>
                      </div>
                    </div>
                    <div>
                      <button
                        className="nova-btn"
                        onClick={() => {
                          setChatInput("Mostre as informações disponíveis sobre os discos e o armazenamento deste computador.");
                          setPage("chat");
                        }}
                      >
                        Verificar
                      </button>
                    </div>
                  </div>

                  {/* Módulo Central de Drivers */}
                  <div className="nova-tool-card">
                    <div className="nova-tool-top">
                      <div className="nova-tool-icon">
                        <Cpu size={19} />
                      </div>
                      <div>
                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>Central de Drivers</strong>
                        <span className="nova-muted">Gerenciar e atualizar drivers do sistema.</span>
                      </div>
                    </div>
                    <div>
                      <button className="nova-btn" onClick={() => setPage("drivers")}>
                        Atualizar
                      </button>
                    </div>
                  </div>

                  {/* Módulo Ferramentas administrativas */}
                  <div className="nova-tool-card">
                    <div className="nova-tool-top">
                      <div className="nova-tool-icon">
                        <Wrench size={19} />
                      </div>
                      <div>
                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>Ferramentas administrativas</strong>
                        <span className="nova-muted">Acessar recursos avançados do Windows e terminal.</span>
                      </div>
                    </div>
                    <div>
                      <button
                        className="nova-btn"
                        onClick={() => {
                          setChatInput("Apresente as ferramentas administrativas nativas do Windows e explique a finalidade de cada uma.");
                          setPage("chat");
                        }}
                      >
                        Acessar
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Atalho flutuante inferior para perguntar sobre o PC */}
              <button
                className="nova-floating-ask"
                onClick={() => {
                  setChatInput("Analise o status geral do meu computador com base nas leituras atuais.");
                  setPage("chat");
                }}
              >
                <MessageSquare size={15} color="#818cf8" />
                <span>Perguntar à NOVA sobre o PC</span>
              </button>
            </div>
          </div>
        )}

        {/* ================= TELA: EXPLORADOR DE ARQUIVOS ================= */}
        {page === "files" && (
          <div style={{ flex: 1, overflowY: "auto", padding: 25 }}>
            <div style={{ maxWidth: 950, margin: "0 auto", display: "grid", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <h2 style={{ margin: "0 0 6px" }}>Explorador de arquivos</h2>
                  <p className="nova-muted" style={{ margin: 0 }}>
                    A NOVA só acessa pastas escolhidas e autorizadas por você.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="nova-btn" onClick={() => void returnToWorkspace()}>
                    <HardDrive size={15} /> Workspace
                  </button>
                  <button className="nova-btn nova-btn-primary" onClick={() => void chooseFolder()}>
                    <FolderOpen size={15} /> Selecionar pasta
                  </button>
                  <button
                    className="nova-btn"
                    onClick={() => void loadFolder(currentFolder || workspace)}
                    disabled={folderLoading}
                  >
                    <RefreshCw size={15} /> Atualizar
                  </button>
                </div>
              </div>

              <section className="nova-card">
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                  <Folder size={17} color="#9d8fff" />
                  <span style={{ fontSize: 12, overflowWrap: "anywhere" }}>{currentFolder || workspace}</span>
                </div>

                {folderRoot && currentFolder && currentFolder !== folderRoot && (
                  <button className="nova-btn" style={{ marginBottom: 12 }} onClick={() => void returnToFolderRoot()}>
                    Voltar à pasta selecionada
                  </button>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 12 }}>
                  <input
                    type="text"
                    value={fileSearch}
                    onChange={(e) => setFileSearch(e.target.value)}
                    placeholder="Buscar arquivos e pastas..."
                    className="nova-input"
                  />
                  <select
                    value={fileTypeFilter}
                    onChange={(e) => setFileTypeFilter(e.target.value as "all" | "file" | "folder")}
                    className="nova-input"
                  >
                    <option value="all">Todos os itens</option>
                    <option value="file">Somente arquivos</option>
                    <option value="folder">Somente pastas</option>
                  </select>
                  <select
                    value={fileSort}
                    onChange={(e) => setFileSort(e.target.value as typeof fileSort)}
                    className="nova-input"
                  >
                    <option value="name-asc">Nome (A–Z)</option>
                    <option value="name-desc">Nome (Z–A)</option>
                    <option value="size-asc">Tamanho (menor primeiro)</option>
                    <option value="size-desc">Tamanho (maior primeiro)</option>
                  </select>
                </div>

                {visibleFiles.map((file) => (
                  <div
                    key={file.name}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: 12,
                      borderTop: "1px solid var(--border-subtle)",
                    }}
                  >
                    {file.type === "folder" ? <Folder size={18} color="#9d8fff" /> : <FileText size={18} />}
                    {file.type === "folder" ? (
                      <button
                        onClick={() => void loadFolder(`${currentFolder}\\${file.name}`)}
                        style={{ flex: 1, textAlign: "left", background: "transparent", border: 0, fontSize: 13, padding: 0 }}
                      >
                        {file.name}
                      </button>
                    ) : (
                      <button
                        onClick={() => void openFilePreview(`${currentFolder}\\${file.name}`)}
                        style={{
                          flex: 1,
                          textAlign: "left",
                          background: "transparent",
                          border: 0,
                          fontSize: 13,
                          padding: 0,
                          overflowWrap: "anywhere",
                        }}
                      >
                        {file.name}
                      </button>
                    )}
                    <span className="nova-muted">{file.type === "folder" ? "Pasta" : formatBytes(file.size)}</span>
                  </div>
                ))}

                {visibleFiles.length === 0 && (
                  <p className="nova-muted">
                    {folderLoading
                      ? "Carregando..."
                      : files.length === 0
                        ? "Nenhum arquivo encontrado nesta pasta."
                        : "Nenhum resultado corresponde aos filtros."}
                  </p>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ================= TELA: MEMÓRIA ================= */}
        {page === "memory" && (
          <div style={{ flex: 1, overflowY: "auto", padding: 25 }}>
            <div style={{ maxWidth: 850, margin: "0 auto", display: "grid", gap: 18 }}>
              <section className="nova-card">
                <h2 style={{ marginTop: 0 }}>Memória da NOVA</h2>
                <p className="nova-muted">Informações que ajudam a NOVA a responder melhor.</p>
                <form onSubmit={addMemory} style={{ display: "grid", gap: 10 }}>
                  <select className="nova-input" value={memoryCategory} onChange={(event) => setMemoryCategory(event.target.value)}>
                    <option>Preferência</option>
                    <option>Estudo</option>
                    <option>Trabalho</option>
                    <option>Projeto</option>
                    <option>Outra informação</option>
                  </select>
                  <textarea
                    className="nova-input"
                    style={{ minHeight: 90, resize: "vertical" }}
                    value={memoryContent}
                    onChange={(event) => setMemoryContent(event.target.value)}
                    placeholder="O que a NOVA deve lembrar?"
                  />
                  <button className="nova-btn nova-btn-primary" type="submit">
                    Salvar memória
                  </button>
                </form>
              </section>

              <section className="nova-card">
                <h3 style={{ marginTop: 0 }}>Memórias salvas ({memories.length})</h3>
                {memories.map((memory) => (
                  <div
                    key={memory.id}
                    style={{
                      padding: "13px 0",
                      borderTop: "1px solid var(--border-subtle)",
                      display: "flex",
                      gap: 12,
                      alignItems: "center",
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <strong style={{ fontSize: 13 }}>{memory.category}</strong>
                      <p style={{ fontSize: 13, color: "#c4c5ce", margin: "4px 0 0" }}>{memory.content}</p>
                    </div>
                    <button className="nova-btn" style={{ color: "#ef8b91" }} onClick={() => void removeMemory(memory.id)}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                {memories.length === 0 && <p className="nova-muted">Nenhuma memória salva.</p>}
              </section>
            </div>
          </div>
        )}

        {/* ================= TELA: CONFIGURAÇÕES ================= */}
        {page === "settings" && (
          <div style={{ flex: 1, overflowY: "auto", padding: 25 }}>
            <div style={{ maxWidth: 850, margin: "0 auto", display: "grid", gap: 18 }}>
              <section className="nova-card">
                <h2 style={{ marginTop: 0 }}>Inteligência artificial</h2>
                <label className="nova-muted" style={{ display: "block", marginBottom: 8 }}>
                  Provedor de conversa
                </label>
                <select className="nova-input" value={provider} onChange={(event) => setProvider(event.target.value)}>
                  <option value="hybrid">Automático: Gemini prioritário, Ollama como alternativa</option>
                  <option value="cloud">Somente Gemini</option>
                  <option value="local">Somente Ollama</option>
                </select>
                <p className="nova-muted">No modo automático, a NOVA AI tenta primeiro o Gemini e utiliza o Ollama como alternativa se necessário.</p>

                <div style={{ borderTop: "1px solid var(--border-subtle)", marginTop: 18, paddingTop: 18 }}>
                  <h3>Google Gemini</h3>
                  <p className="nova-muted">
                    Chave: {geminiConfigured ? "Configurada" : "Não configurada"}. A chave salva nunca é exibida.
                  </p>
                  <label className="nova-muted">Nova chave API</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="nova-input"
                    value={geminiKey}
                    onChange={(event) => setGeminiKey(event.target.value)}
                    placeholder="Cole sua chave para cadastrar ou substituir"
                  />
                  <label className="nova-muted" style={{ display: "block", marginTop: 12 }}>
                    Modelo Gemini
                  </label>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <select
                      className="nova-input"
                      style={{ flex: 1 }}
                      value={geminiModel}
                      onChange={(event) => setGeminiModel(event.target.value)}
                      disabled={!geminiConfigured || geminiModelsLoading || geminiModels.length === 0}
                    >
                      <option value={geminiModel}>
                        {geminiModels.find((model) => model.name === geminiModel)?.display_name || geminiModel}
                      </option>
                      {geminiModels
                        .filter((model) => model.name !== geminiModel)
                        .map((model) => (
                          <option key={model.name} value={model.name}>
                            {model.display_name} ({model.name})
                          </option>
                        ))}
                    </select>
                    <button
                      className="nova-btn"
                      disabled={!geminiConfigured || geminiModelsLoading}
                      onClick={() => void loadGeminiModels()}
                    >
                      {geminiModelsLoading ? "Carregando..." : "Atualizar"}
                    </button>
                  </div>
                  {geminiModelsMessage && <p className="nova-muted">{geminiModelsMessage}</p>}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <button className="nova-btn nova-btn-primary" disabled={settingsBusy} onClick={() => void saveProviderSettings()}>
                      Salvar Gemini
                    </button>
                    <button
                      className="nova-btn"
                      disabled={settingsBusy || !geminiConfigured}
                      onClick={() => void saveProviderSettings(true)}
                    >
                      Remover chave
                    </button>
                    <button className="nova-btn" disabled={!geminiConfigured} onClick={() => void testGeminiConnection()}>
                      Testar conexão
                    </button>
                  </div>
                  {geminiTestStatus && <p className="nova-muted">{geminiTestStatus}</p>}
                </div>

                <div style={{ borderTop: "1px solid var(--border-subtle)", marginTop: 18, paddingTop: 18 }}>
                  <h3>Ollama local</h3>
                  <p className="nova-muted">
                    Serviço: {ollamaAvailable ? "Disponível" : "Indisponível"}. Modelos instalados: {ollamaModels.length}.
                  </p>
                  <label className="nova-muted">Modelo ativo</label>
                  <select
                    className="nova-input"
                    value={ollamaModel}
                    onChange={(event) => setOllamaModel(event.target.value)}
                    disabled={!ollamaAvailable || ollamaModels.length === 0}
                  >
                    {ollamaModels.map((model) => (
                      <option key={model.name} value={model.name}>
                        {model.name}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <button
                      className="nova-btn nova-btn-primary"
                      disabled={settingsBusy || !ollamaAvailable || ollamaModels.length === 0}
                      onClick={() => void selectOllamaModel()}
                    >
                      Usar modelo selecionado
                    </button>
                    <button className="nova-btn" disabled={settingsBusy} onClick={() => void loadOllamaModels()}>
                      <RefreshCw size={14} /> Atualizar lista
                    </button>
                  </div>

                  <label className="nova-muted" style={{ display: "block", marginTop: 16 }}>
                    Instalar outro modelo
                  </label>
                  <select
                    className="nova-input"
                    value={newOllamaModel}
                    onChange={(event) => setNewOllamaModel(event.target.value)}
                    disabled={!ollamaAvailable}
                  >
                    <option value="">Selecione um modelo...</option>
                    {OLLAMA_MODEL_CATALOG.map((item) => {
                      const installed = ollamaModels.some((model) => model.name === item.name);
                      return (
                        <option key={item.name} value={item.name}>
                          {item.label}
                          {installed ? " — Instalado" : ""}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    className="nova-btn"
                    style={{ marginTop: 10 }}
                    disabled={settingsBusy || !ollamaAvailable || !newOllamaModel.trim()}
                    onClick={() => void installOllamaModel()}
                  >
                    Instalar modelo
                  </button>

                  <label className="nova-muted" style={{ display: "block", marginTop: 18 }}>
                    Desinstalar modelo
                  </label>
                  <select
                    className="nova-input"
                    value={ollamaModelToUninstall}
                    onChange={(event) => setOllamaModelToUninstall(event.target.value)}
                    disabled={!ollamaAvailable || settingsBusy || ollamaModels.every((model) => model.name === ollamaModel)}
                  >
                    <option value="">Selecione um modelo instalado...</option>
                    {ollamaModels
                      .filter((model) => model.name !== ollamaModel)
                      .map((model) => (
                        <option key={model.name} value={model.name}>
                          {model.name}
                        </option>
                      ))}
                  </select>
                  <button
                    className="nova-btn"
                    style={{ marginTop: 10 }}
                    disabled={settingsBusy || !ollamaAvailable || !ollamaModelToUninstall}
                    onClick={() => void uninstallOllamaModel()}
                  >
                    Desinstalar modelo
                  </button>

                  {ollamaInstallJob && (
                    <div style={{ marginTop: 14 }}>
                      <p className="nova-muted">
                        {ollamaInstallJob.model}: {ollamaInstallJob.status}
                      </p>
                      <progress
                        value={ollamaInstallJob.total > 0 ? ollamaInstallJob.completed : 0}
                        max={ollamaInstallJob.total > 0 ? ollamaInstallJob.total : 1}
                        style={{ width: "100%" }}
                      />
                      <p className="nova-muted">
                        {ollamaInstallJob.total > 0
                          ? `${Math.round((ollamaInstallJob.completed / ollamaInstallJob.total) * 100)}%`
                          : "Preparando instalação..."}
                      </p>
                    </div>
                  )}
                </div>
              </section>

              <section className="nova-card">
                <h2 style={{ marginTop: 0 }}>Segurança &amp; Sobre</h2>
                <p style={{ color: "#b6b8c4", fontSize: 13, lineHeight: 1.6 }}>
                  As ferramentas desta versão trabalham dentro da pasta workspace autorizada. As ações do agente exigem aprovação individual.
                </p>
                <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--status-green)", fontSize: 13 }}>
                  <ShieldCheck size={18} /> Proteção básica ativa · NOVA AI Versão 3.0
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ================= TELA: CENTRAL DE APLICATIVOS ================= */}
        {page === "apps" && (
          <div style={{ flex: 1, overflowY: "auto", padding: 25 }}>
            <div style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gap: 18 }}>
              <section className="nova-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <h2 style={{ margin: 0 }}>Aplicativos instalados</h2>
                    <p className="nova-muted">Consulte os programas encontrados no Windows.</p>
                  </div>
                  <button className="nova-btn" onClick={() => void loadInstalledApps()} disabled={appsLoading}>
                    Atualizar lista
                  </button>
                </div>
                <p className="nova-muted">{appsMessage || "Aguardando consulta."}</p>
                {appsLoading && <p className="nova-muted">Carregando...</p>}
                <div style={{ display: "grid", gap: 8 }}>
                  {installedApps.map((app, index) => (
                    <div
                      key={`${app.id}-${index}`}
                      className="nova-card"
                      style={{
                        padding: 12,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <strong>{app.name}</strong>
                        <p className="nova-muted" style={{ margin: "4px 0 0" }}>
                          ID: {app.id} · Versão: {app.version || "Não informada"}
                        </p>
                      </div>
                      <button
                        className="nova-btn"
                        onClick={() => {
                          setPage("chat");
                          void sendAgentTask(
                            undefined,
                            `Prepare uma proposta para desinstalar o aplicativo "${app.name}" com o ID de pacote "${app.id}". Não execute sem minha aprovação.`,
                            { source: "apps", app_operation: "uninstall", package_id: app.id, app_name: app.name }
                          );
                        }}
                      >
                        Propor desinstalação
                      </button>
                    </div>
                  ))}
                  {!appsLoading && installedApps.length === 0 && (
                    <p className="nova-muted">Nenhum aplicativo listado. Atualize a consulta.</p>
                  )}
                </div>
              </section>

              <section className="nova-card">
                <h2 style={{ marginTop: 0 }}>Pesquisar aplicativos</h2>
                <p className="nova-muted">Pesquise pacotes disponíveis no catálogo WinGet.</p>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void searchAvailableApps();
                  }}
                  style={{ display: "flex", gap: 10, flexWrap: "wrap" }}
                >
                  <input
                    value={appSearchQuery}
                    onChange={(event) => setAppSearchQuery(event.target.value)}
                    placeholder="Nome ou ID do aplicativo"
                    className="nova-input"
                    style={{ flex: 1, minWidth: 220 }}
                  />
                  <button className="nova-btn nova-btn-primary" type="submit" disabled={appsLoading || !appSearchQuery.trim()}>
                    Pesquisar
                  </button>
                </form>

                <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
                  {appSearchResults.map((app, index) => (
                    <div
                      key={`${app.id}-${index}`}
                      className="nova-card"
                      style={{
                        padding: 12,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <strong>{app.name}</strong>
                        <p className="nova-muted" style={{ margin: "4px 0 0" }}>
                          ID: {app.id} · Versão: {app.version || "Não informada"}
                        </p>
                      </div>
                      <button
                        className="nova-btn nova-btn-primary"
                        onClick={() => {
                          setPage("chat");
                          void sendAgentTask(
                            undefined,
                            `Prepare uma proposta para instalar o aplicativo "${app.name}" usando exatamente o ID de pacote "${app.id}". Não instale sem minha aprovação.`,
                            { source: "apps", app_operation: "install", package_id: app.id, app_name: app.name }
                          );
                        }}
                      >
                        Propor instalação
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ================= TELA: CENTRAL DE DRIVERS ================= */}
        {page === "drivers" && (
          <div style={{ flex: 1, overflowY: "auto", padding: 25 }}>
            <div style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gap: 18 }}>
              <section className="nova-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                  <div>
                    <strong style={{ fontSize: 16 }}>Visão geral dos drivers</strong>
                    <div className="nova-muted">Informações consultadas diretamente no Windows.</div>
                  </div>
                  <button className="nova-btn" onClick={() => void loadDrivers()} disabled={driversLoading}>
                    <RefreshCw size={15} /> {driversLoading ? "Carregando..." : "Atualizar lista"}
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginTop: 18 }}>
                  <div className="nova-card" style={{ padding: 14 }}>
                    <div className="nova-muted">Drivers identificados</div>
                    <strong style={{ fontSize: 25 }}>{drivers.length}</strong>
                  </div>
                  <div className="nova-card" style={{ padding: 14 }}>
                    <div className="nova-muted">Resultados filtrados</div>
                    <strong style={{ fontSize: 25 }}>{filteredDrivers.length}</strong>
                  </div>
                  <div className="nova-card" style={{ padding: 14 }}>
                    <div className="nova-muted">Com código de problema</div>
                    <strong style={{ fontSize: 25 }}>
                      {drivers.filter((driver) => driver.problem_code != null && driver.problem_code !== 0).length}
                    </strong>
                  </div>
                  <div className="nova-card" style={{ padding: 14 }}>
                    <div className="nova-muted">Atualizações oferecidas</div>
                    <strong style={{ fontSize: 25 }}>{driverUpdates.length}</strong>
                  </div>
                </div>

                {driversError && <p style={{ color: "var(--status-red)", marginBottom: 0 }}>{driversError}</p>}
              </section>

              <section className="nova-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                  <strong style={{ fontSize: 16 }}>Atualizações de drivers</strong>
                  <button className="nova-btn" onClick={() => void loadDriverUpdates()} disabled={updatesLoading}>
                    <RefreshCw size={15} /> {updatesLoading ? "Consultando..." : "Verificar atualizações"}
                  </button>
                </div>
                <p className="nova-muted">Fonte: Windows Update. Esta consulta não baixa nem instala atualizações.</p>
                {updatesMessage && <p style={{ marginBottom: 8 }}>{updatesMessage}</p>}
                {driverUpdates.length === 0 && !updatesLoading && (
                  <p className="nova-muted">
                    Nenhuma atualização foi oferecida nesta consulta. Isso não garante que todos os drivers estejam na versão mais recente.
                  </p>
                )}

                {driverUpdates.map((update) => (
                  <div key={`${update.update_id}-${update.revision}`} className="nova-card" style={{ padding: 13, marginTop: 10 }}>
                    <strong>{update.title || "Atualização de driver"}</strong>
                    <div className="nova-muted">
                      Fabricante: {update.driver_manufacturer || "Não informado"} · Modelo: {update.driver_model || "Não informado"}
                    </div>
                    <div className="nova-muted">
                      Fornecedor: {update.driver_provider || "Não informado"} · Versão: {update.driver_version || "Não informada"}
                    </div>
                    {update.driver_date && <div className="nova-muted">Data: {update.driver_date}</div>}
                    {update.driver_hardware_id && (
                      <div className="nova-muted">
                        ID de hardware informado: <code>{update.driver_hardware_id}</code>
                      </div>
                    )}
                    {(() => {
                      const matches = findMatchingDriverDevices(update, drivers, driverHardwareDetails);
                      const hasHardwareDetails = Object.keys(driverHardwareDetails).length > 0;
                      return (
                        <div className="nova-muted" style={{ marginTop: 8 }}>
                          <strong>Compatibilidade identificada: </strong>
                          {!update.driver_hardware_id
                            ? "O Windows Update não forneceu o ID de hardware."
                            : matches.length > 0
                              ? `Correspondência exata: ${matches.join(", ")}`
                              : hasHardwareDetails
                                ? "Nenhuma correspondência exata nos dispositivos consultados."
                                : "Consulte os IDs de hardware dos dispositivos para comparar."}
                        </div>
                      );
                    })()}
                    {update.description && <p style={{ marginBottom: 0 }}>{update.description}</p>}
                    <button
                      className="nova-btn nova-btn-primary"
                      style={{ marginTop: 10 }}
                      disabled={preparingUpdateId !== null}
                      onClick={() => void prepareDriverUpdate(update)}
                    >
                      {preparingUpdateId === `${update.update_id}-${update.revision}` ? "Preparando..." : "Preparar instalação"}
                    </button>
                  </div>
                ))}
              </section>

              <section className="nova-card">
                <strong style={{ fontSize: 16 }}>Drivers instalados</strong>
                <input
                  className="nova-input"
                  style={{ marginTop: 14 }}
                  placeholder="Pesquisar por nome, fabricante, versão ou dispositivo..."
                  value={driverSearch}
                  onChange={(event) => setDriverSearch(event.target.value)}
                />

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginTop: 10 }}>
                  <select
                    className="nova-input"
                    value={driverManufacturerFilter}
                    onChange={(event) => setDriverManufacturerFilter(event.target.value)}
                  >
                    <option value="all">Todos os fabricantes</option>
                    {Array.from(new Set(drivers.map((driver) => driver.manufacturer).filter(Boolean)))
                      .sort()
                      .map((manufacturer) => (
                        <option key={manufacturer} value={manufacturer}>
                          {manufacturer}
                        </option>
                      ))}
                  </select>

                  <select className="nova-input" value={driverStatusFilter} onChange={(event) => setDriverStatusFilter(event.target.value)}>
                    <option value="all">Todos os status</option>
                    <option value="OK">Status OK</option>
                    <option value="Error">Status Error</option>
                    <option value="problem">Com código de problema</option>
                  </select>

                  <select
                    className="nova-input"
                    value={driverRecordTypeFilter}
                    onChange={(event) => setDriverRecordTypeFilter(event.target.value)}
                  >
                    <option value="all">Todos os tipos de registro</option>
                    {Array.from(new Set(drivers.map((driver) => driver.record_type).filter(Boolean)))
                      .sort()
                      .map((recordType) => (
                        <option key={recordType} value={recordType}>
                          {recordType}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="nova-muted" style={{ marginTop: 12 }}>
                  Exibindo {filteredDrivers.length} de {drivers.length} registros.
                </div>

                {driversLoading && <p className="nova-muted">Carregando drivers...</p>}
                {!driversLoading && filteredDrivers.length === 0 && (
                  <p className="nova-muted">Nenhum driver corresponde aos filtros selecionados.</p>
                )}

                <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                  {filteredDrivers.map((driver, index) => (
                    <article key={driver.device_id || driver.inf || `${driver.name}-${index}`} className="nova-card" style={{ padding: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                        <strong>{driver.name || "Dispositivo sem nome"}</strong>
                        <span className="nova-muted">
                          {driver.status || "Status desconhecido"} · {getDriverDiagnosticLabel(driver)}
                        </span>
                      </div>
                      <div className="nova-muted">
                        Fabricante: {driver.manufacturer || "Não informado"} · Fornecedor: {driver.provider || "Não informado"}
                      </div>
                      <div className="nova-muted">
                        Versão: {driver.version || "Não informada"} · Data: {driver.date || "Não informada"}
                      </div>
                      <div className="nova-muted">
                        Classe: {driver.class || "Não informada"} · Tipo: {driver.record_type || "Não classificado"}
                      </div>
                      <div className="nova-muted">
                        INF: {driver.inf || "Não informado"} · Assinatura:{" "}
                        {driver.signed === true ? "Assinado" : driver.signed === false ? "Não assinado" : "Não informada"}
                      </div>

                      {driver.problem_code != null && driver.problem_code !== 0 && (
                        <div style={{ color: "#e6b66a", marginTop: 7 }}>
                          Código de problema: {driver.problem_code}
                          {driver.problem ? ` — ${driver.problem}` : ""}
                        </div>
                      )}

                      <button
                        className="nova-btn"
                        style={{ marginTop: 10 }}
                        disabled={!driver.device_id || loadingDriverHardwareId === driver.device_id}
                        onClick={() => void loadDriverHardwareDetails(driver.device_id)}
                      >
                        {loadingDriverHardwareId === driver.device_id
                          ? "Consultando..."
                          : driverHardwareDetails[driver.device_id]
                            ? "Atualizar detalhes"
                            : "Consultar IDs de hardware"}
                      </button>

                      {driverHardwareError[driver.device_id] && (
                        <p style={{ color: "var(--status-red)", marginBottom: 0 }}>{driverHardwareError[driver.device_id]}</p>
                      )}

                      {driverHardwareDetails[driver.device_id] && (
                        <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                          <strong>Identificação de hardware</strong>
                          {driverHardwareDetails[driver.device_id].hardware_ids.length > 0 && (
                            <div>
                              <div className="nova-muted">IDs de hardware:</div>
                              {driverHardwareDetails[driver.device_id].hardware_ids.map((id) => (
                                <code key={id} style={{ display: "block", overflowWrap: "anywhere" }}>
                                  {id}
                                </code>
                              ))}
                            </div>
                          )}
                          {driverHardwareDetails[driver.device_id].compatible_ids.length > 0 && (
                            <div>
                              <div className="nova-muted">IDs compatíveis:</div>
                              {driverHardwareDetails[driver.device_id].compatible_ids.map((id) => (
                                <code key={id} style={{ display: "block", overflowWrap: "anywhere" }}>
                                  {id}
                                </code>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ================= TELA: CENTRAL DE LIMPEZA ================= */}
        {page === "cleanup" && (
          <div style={{ flex: 1, overflowY: "auto", padding: 25 }}>
            <div style={{ maxWidth: 900, margin: "0 auto", width: "100%" }}>
              <section className="nova-card" style={{ marginBottom: 18 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                  <Sparkles size={20} color="#7c8aff" />
                  <strong style={{ fontSize: 17 }}>Análise de arquivos temporários</strong>
                </div>
                <p className="nova-muted">
                  Analise os arquivos temporários e revise a proposta antes de autorizar qualquer limpeza.
                </p>
                <button
                  className="nova-btn nova-btn-primary"
                  disabled={loading}
                  onClick={() =>
                    void sendAgentTask(
                      undefined,
                      "Analise os arquivos temporários do Windows e prepare uma proposta de limpeza para minha aprovação. Não execute a limpeza sem autorização."
                    )
                  }
                >
                  {loading ? "Analisando..." : "Analisar arquivos temporários"}
                </button>
              </section>

              {messages
                .filter(
                  (message) =>
                    message.role === "assistant" &&
                    (message.proposals?.some((proposal) => proposal.action === "cleanup_temp_files") ||
                      /limpez|tempor.r|arquivo/i.test(message.content))
                )
                .map((message, index) => (
                  <section key={message.id ?? `cleanup-message-${index}`} className="nova-card" style={{ marginBottom: 14 }}>
                    <p style={{ marginTop: 0, whiteSpace: "pre-wrap" }}>{message.content}</p>
                    {message.proposals
                      ?.filter((proposal) => proposal.action === "cleanup_temp_files")
                      .map((proposal) => (
                        <div key={proposal.id} className="nova-card" style={{ marginTop: 12, borderColor: "#5b4ce6" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                            <ShieldCheck size={19} color="#9d8fff" />
                            <strong>Proposta de limpeza — autorização necessária</strong>
                            <span className="nova-muted" style={{ marginLeft: "auto" }}>
                              #{proposal.id}
                            </span>
                          </div>
                          <div style={{ fontSize: 13, marginBottom: 8 }}>
                            {proposal.summary || "Revise os dados antes de aprovar."}
                          </div>
                          <div style={{ fontSize: 13 }}>
                            Arquivos selecionados:{" "}
                            {typeof proposal.arguments.total_files === "number" ? proposal.arguments.total_files : "—"}
                          </div>
                          <div style={{ fontSize: 13, marginTop: 5 }}>
                            Espaço estimado:{" "}
                            {typeof proposal.arguments.total_size_bytes === "number"
                              ? formatBytes(proposal.arguments.total_size_bytes)
                              : "—"}
                          </div>

                          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
                            <label htmlFor={`cleanup-center-limit-${proposal.id}`} style={{ fontSize: 12 }}>
                              Quantidade máxima:
                            </label>
                            <input
                              id={`cleanup-center-limit-${proposal.id}`}
                              type="number"
                              min={1}
                              max={1000}
                              step={1}
                              value={cleanupFileLimits[proposal.id] ?? "100"}
                              onChange={(event) =>
                                setCleanupFileLimits((current) => ({
                                  ...current,
                                  [proposal.id]: event.target.value,
                                }))
                              }
                              disabled={busyAction !== null}
                              className="nova-input"
                              style={{ width: 100, padding: "6px 9px" }}
                            />
                            <button
                              type="button"
                              className="nova-btn"
                              disabled={busyAction !== null}
                              onClick={() => void resizeCleanupProposal(proposal)}
                            >
                              {busyAction === proposal.id ? "Atualizando..." : "Atualizar seleção"}
                            </button>
                          </div>

                          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                            <button
                              className="nova-btn"
                              style={{ background: "#18784f", borderColor: "#18784f", color: "#fff" }}
                              disabled={busyAction !== null}
                              onClick={() => void approveAction(proposal)}
                            >
                              <CheckCircle2 size={15} />
                              {busyAction === proposal.id ? "Executando..." : "Aprovar e executar"}
                            </button>
                            <button
                              className="nova-btn"
                              disabled={busyAction !== null}
                              onClick={() => void cancelAction(proposal)}
                            >
                              <X size={15} /> Cancelar proposta
                            </button>
                          </div>
                        </div>
                      ))}
                  </section>
                ))}

              {!loading &&
                !messages.some(
                  (message) =>
                    message.role === "assistant" &&
                    (message.proposals?.some((proposal) => proposal.action === "cleanup_temp_files") ||
                      /limpez|tempor.r|arquivo/i.test(message.content))
                ) && (
                  <p className="nova-muted">
                    Nenhuma análise de limpeza nesta conversa. Use o botão acima para começar.
                  </p>
                )}
            </div>
          </div>
        )}

        {/* Modal da Central de Ajuda (apresentação inicial e consulta posterior) */}
        {helpOpen && (
          <div
            className="nova-help-overlay"
            onClick={closeHelp}
          >
            <section
              className="nova-help-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="nova-help-title"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="nova-help-header">
                <div className="nova-help-heading">
                  <div className="nova-help-icon">
                    <Sparkles size={23} />
                  </div>
                  <div>
                    <strong id="nova-help-title">Bem-vindo à NOVA AI</strong>
                    <p>Conheça as ferramentas disponíveis no seu assistente.</p>
                  </div>
                </div>
                <button
                  className="nova-btn nova-help-close"
                  onClick={closeHelp}
                  aria-label="Fechar ajuda"
                  title="Fechar"
                >
                  <X size={18} />
                </button>
              </header>

              <div className="nova-help-content">
                <div className="nova-help-intro">
                  A NOVA AI reúne inteligência artificial e ferramentas
                  para ajudar você a utilizar e gerenciar o Windows.
                </div>

                <div className="nova-help-grid">
                  <article className="nova-help-card">
                    <Bot size={20} />
                    <strong>Conversas com IA</strong>
                    <p>Converse com o Gemini prioritariamente e utilize o Ollama como alternativa no modo automático.</p>
                  </article>

                  <article className="nova-help-card">
                    <FolderOpen size={20} />
                    <strong>Arquivos</strong>
                    <p>Pesquise, organize e visualize arquivos e pastas autorizados.</p>
                  </article>

                  <article className="nova-help-card">
                    <ImagePlus size={20} />
                    <strong>Imagens e vídeos</strong>
                    <p>Envie imagens e vídeos para a IA analisar o conteúdo.</p>
                  </article>

                  <article className="nova-help-card">
                    <LayoutGrid size={20} />
                    <strong>Aplicativos</strong>
                    <p>Pesquise programas, consulte os instalados e solicite instalação ou desinstalação com confirmação.</p>
                  </article>

                  <article className="nova-help-card">
                    <Monitor size={20} />
                    <strong>Central do Windows</strong>
                    <p>Acesse ferramentas e informações para administrar o computador.</p>
                  </article>

                  <article className="nova-help-card">
                    <Cpu size={20} />
                    <strong>Central de Drivers</strong>
                    <p>Consulte os drivers instalados e procure atualizações disponíveis.</p>
                  </article>

                  <article className="nova-help-card">
                    <Trash2 size={20} />
                    <strong>Central de Limpeza</strong>
                    <p>Analise arquivos temporários e revise propostas antes de executar limpezas.</p>
                  </article>

                  <article className="nova-help-card">
                    <Settings size={20} />
                    <strong>Configurações</strong>
                    <p>Configure provedores de IA, modelos e preferências do assistente.</p>
                  </article>

                  <article className="nova-help-card">
                    <Brain size={20} />
                    <strong>Memória</strong>
                    <p>Consulte e gerencie informações salvas pela NOVA AI.</p>
                  </article>
                </div>

                <div className="nova-help-tip">
                  <ShieldCheck size={18} />
                  <p>
                    Ações que modificam o computador dependem de confirmação.
                    Revise as propostas antes de autorizá-las.
                  </p>
                </div>
              </div>

              <footer className="nova-help-footer">
                <label className="nova-help-preference">
                  <input
                    type="checkbox"
                    checked={!helpAutoShow}
                    onChange={(event) => setHelpAutoShow(!event.target.checked)}
                  />
                  Não mostrar automaticamente novamente
                </label>
                <button className="nova-btn nova-btn-primary" onClick={closeHelp}>
                  Entendi, começar
                </button>
              </footer>
            </section>
          </div>
        )}

        {/* Modal de pré-visualização de arquivos e imagens */}
        {previewFile && (
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 1000,
              background: "rgba(0, 0, 0, 0.72)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 20,
            }}
          >
            <section
              className="nova-card"
              style={{
                width: "min(850px, 100%)",
                maxHeight: "85vh",
                padding: 0,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              <header
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: 16,
                  borderBottom: "1px solid var(--border-subtle)",
                }}
              >
                <FileText size={19} />
                <strong style={{ flex: 1, overflowWrap: "anywhere" }}>{previewFile.split(/[\\/]/).pop()}</strong>
                <button
                  onClick={() => {
                    setPreviewFile(null);
                    setPreviewContent(null);
                    setPreviewImageUrl(null);
                  }}
                  className="nova-btn"
                >
                  Fechar
                </button>
              </header>
              <div style={{ padding: 18, overflow: "auto", minHeight: 180, fontSize: 13, lineHeight: 1.6 }}>
                {previewLoading ? (
                  <p className="nova-muted">Carregando conteúdo...</p>
                ) : previewImageUrl ? (
                  <img
                    src={previewImageUrl}
                    alt={previewFile.split(/[\\/]/).pop() ?? "Imagem"}
                    style={{ display: "block", maxWidth: "100%", maxHeight: "70vh", objectFit: "contain", margin: "0 auto" }}
                  />
                ) : (
                  <pre style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "Consolas, monospace" }}>
                    {previewContent}
                  </pre>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;