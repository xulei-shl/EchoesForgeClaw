export interface User {
  id: number | string;
  username: string;
  role?: 'admin' | 'user';
  is_active?: boolean;
  created_at?: string;
  avatar?: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface ApiError {
  message: string;
  code?: string;
  status?: number;
}

/** Agent 中间步骤（FastClaw 事件归一化后的展示形态，持久化到历史记录） */
export interface AgentStep {
  type: 'agent_tool_call' | 'agent_tool_result' | 'agent_status';
  id?: string;
  name?: string;
  arguments?: string;
  result?: string;
  message?: string;
}

/** 生成记录各阶段结果（image_generation 节点为 stage1/2/3 结构；其他节点类型由各自保存方定义） */
export interface GenerationStageResults {
  stage1?: {
    isbn?: string;
    /** 豆瓣元数据快照 */
    metadata?: Record<string, any>;
  };
  stage2?: {
    prompt?: string;
    /** 上游图片分析节点的分析文本 */
    analysis?: string;
    /** Agent 模式中间步骤（持久化，刷新/历史页仍可见） */
    agent_steps?: AgentStep[];
  };
  stage3?: {
    image_url?: string;
    prompt?: string;
    /** Agent 模式中间步骤（持久化，刷新/历史页仍可见） */
    agent_steps?: AgentStep[];
  };
  /** 结果节点的上游连线子图快照（含结果节点，字段已清洗降体积）；
   *  历史/画廊「画板」导入时用于重建完整连线链路（无快照的老记录回退 3 节点拼接）。 */
  graph_snapshot?: GraphSnapshot;
}

/** 画板连线子图快照：结果节点 + 全部上游可达节点（沿入边 BFS 到根），序列化自前端画布。 */
export interface GraphSnapshot {
  /** 快照结构版本号（现阶段固定 1，后续演进做迁移/兼容） */
  version: 1;
  /** 快照内结果节点 id（导入时据此恢复收藏/公开等映射） */
  resultNodeId: string;
  nodes: GraphSnapshotNode[];
  edges: GraphSnapshotEdge[];
}

export interface GraphSnapshotNode {
  id: string;
  /** 节点模板类型 */
  type: CanvasNodeType;
  /** 节点模板配置 id（节点变体）；无则使用默认配置 */
  configId?: number;
  configName?: string;
  x: number;
  y: number;
  /** 清洗后的节点数据（去掉瞬态字段/base64/超长文本，见 graphSnapshotSanitize） */
  data: any;
}

export interface GraphSnapshotEdge {
  source: string;
  target: string;
}

/** 历史 / 收藏 / 画廊共用的生成记录 */
export interface Generation {
  id: number;
  /** 产出该结果的节点模板类型（image_generation 等），取代旧 module 维度 */
  node_type: string;
  name: string;
  stage_results: GenerationStageResults;
  /** 最终产物地址（图片/音频/视频等 URL；文本类结果可为空） */
  result_url?: string | null;
  status: string;
  created_at: string;
  is_favorited?: boolean;
  is_public?: boolean;
  /** 公开画廊中分享者的用户名 */
  username?: string | null;
}

export type GalleryMode = 'history' | 'favorites' | 'gallery';

/** 节点类型及其在作用域内的记录数量（类型筛选项） */
export interface NodeTypeCount {
  node_type: string;
  count: number;
}

/** 列表接口的分页响应信封 */
export interface GenerationPage {
  items: Generation[];
  total: number;
  skip: number;
  limit: number;
  /** 当前作用域内各节点类型的记录数量（类型筛选项；不受 keyword/node_type 过滤影响） */
  node_type_counts?: NodeTypeCount[];
}

/* ===================================================================== */
/* 管理后台（Phase 6）类型                                              */
/* ===================================================================== */

/** 模型类型：text（文本）/ multimodal（多模态）/ image（图像）/ video（视频）/ audio（音频） */
export type LLMKind = 'text' | 'multimodal' | 'image' | 'video' | 'audio';

export interface LLMConfig {
  id: number;
  name: string;
  kind: LLMKind;
  base_url: string;
  model_name: string;
  /** pi 集成 API 格式：'anthropic' = Anthropic Messages，空/其它 = OpenAI 兼容（仅 Skill Agent 路径生效） */
  api_format?: string | null;
  /** pi 集成 OpenAI 兼容路径的思考 wire 格式（deepseek/qwen-chat-template/...，空 = 默认 reasoning_effort） */
  thinking_format?: string | null;
  /** 模型上下文窗口大小（token；空 = 默认 128000） */
  context_window?: number | null;
  /** 模型最大输出 token（空 = 默认 16384） */
  max_tokens?: number | null;
  is_active: boolean;
  /** 是否已配置 api_key（api_key 本身永不回传） */
  has_api_key: boolean;
  created_at: string;
}

export interface LLMConfigPayload {
  name: string;
  kind: LLMKind;
  api_key?: string;
  base_url?: string;
  model_name?: string;
  api_format?: string;
  thinking_format?: string;
  context_window?: number | null;
  max_tokens?: number | null;
  is_active?: boolean;
}

export interface PromptTemplate {
  id: number;
  /** 系统种子身份标识（仅启动写入使用，用户模板为空，只读） */
  key?: string | null;
  name: string;
  /** 所属节点模板类型（text_generation / image_analysis 等） */
  node_type: string;
  content: string;
  is_active: boolean;
  created_at: string;
}

export interface PromptTemplatePayload {
  name: string;
  node_type: string;
  content: string;
  is_active?: boolean;
}

export interface FastClawAgentConfig {
  id: number;
  name: string;
  /** FastClaw agent 真实名字（如 "Xulei"），拉取选择/懒解析回填后可用 */
  agent_name?: string;
  base_url: string;
  agent_id: string;
  is_active: boolean;
  /** 是否已配置 api_key（api_key 本身永不回传） */
  has_api_key: boolean;
  created_at: string;
  /** 管理端绑定的共享 skill 名（agent 级共享，所有会话共用，不由画布节点决定） */
  skills: string[];
}

export interface FastClawAgentConfigPayload {
  name: string;
  agent_name?: string;
  base_url?: string;
  api_key?: string;
  agent_id?: string;
  is_active?: boolean;
  skills?: string[];
}

/** 管理端可选的 FastClaw Agent 技能（来自共享区 / 同捆包）。 */
export interface FastClawSkillCatalogItem {
  name: string;
  description: string;
  source: 'shared' | 'bundled';
}

/** 保存配置 / 手动重推后返回的落盘结果。 */
export interface FastClawSkillSyncResult {
  root: string | null;
  target_dir: string;
  synced: string[];
  skipped: string[];
  removed: string[];
  unchanged: number;
  warning?: string;
}

export interface SkillAgentConfig {
  id: number;
  name: string;
  /** 引用的「模型配置」（url/key/model 全部复用之） */
  llm_config_id: number | null;
  /** 引用的「提示词模板」（作为系统提示词，可空） */
  prompt_id: number | null;
  /** 引用的「绘图模型配置」（kind='image'，可空 = 不启用绘图工具） */
  image_llm_config_id: number | null;
  llm_config_name?: string | null;
  prompt_name?: string | null;
  image_llm_config_name?: string | null;
  /** 展示用（引用解析或旧字段回退） */
  base_url: string;
  model_name: string;
  system_prompt: string;
  is_active: boolean;
  /** 是否已配置 api_key（api_key 本身永不回传） */
  has_api_key: boolean;
  created_at: string;
}

export interface SkillAgentConfigPayload {
  name: string;
  llm_config_id?: number | null;
  prompt_id?: number | null;
  image_llm_config_id?: number | null;
  is_active?: boolean;
}

/* ===================================================================== */
/* 节点画板（Phase 6 重构）                                              */
/* ===================================================================== */

/** 节点模板类型（bookplate 模块） */
export type CanvasNodeType =
  | 'book_info'
  | 'image_analysis'
  | 'text_generation'
  | 'image_generation'
  /** 文本节点：手动编辑 Markdown 文本（无需配置） */
  | 'text'
  /** 图片上传节点：手动上传一张图片（无需配置） */
  | 'image_upload'
  /** AI 对话节点：多轮对话 AI 助手（可绑定 LLM / Agent） */
  | 'chat'
  /** 文本聚合节点：用占位符模板把多个上级文本按自定义格式拼接（无需配置，纯文本变换） */
  | 'text_aggregate'
  /** 提示词检索节点：从 Bifrost 提示词库检索选用后供下游节点使用（无需配置） */
  | 'prompt_search'
  /** Skill 检索节点：从 Bifrost 检索或上传本地 skill zip，传入 Skill Agent */
  | 'skill_search'
  /** 万年历节点：查询指定日期的节假日与农历万年历（无需配置） */
  | 'calendar'
  /** 天气查询节点：查询指定城市当前天气，可连线文本节点传入城市（无需配置） */
  | 'weather'
  /** 城市地图海报节点：搜索城市并生成地图海报图片（多模态工具，浏览器端渲染导出，无需配置） */
  | 'map_poster'
  /** 图片检索节点：检索 Unsplash / Pixabay 免版权图片并选一张作为图片输出（多模态工具，无需配置） */
  | 'image_search'
  /** 艺术图片检索节点：聚合 13 家博物馆开放图片 API，关键词检索或随机浏览并选一张作为图片输出（GLAM 工具，无需配置） */
  | 'art_image_search'
  /** 知乎检索节点：知乎开发者平台 3 类检索（站内搜索 / 全网搜索 / 直答），结果以文本输出（文本工具，无需配置） */
  | 'zhihu_search'
  /** Wikipedia 检索节点：Wikipedia 官方公开词条检索 + 文章全文，结果以文本输出（文本工具，匿名无需密钥） */
  | 'wikipedia_search'
  /** 文本翻译节点：哔哩翻译 / Google / Google 2 / Edge 翻译多引擎，支持随机源与自动降级（文本工具） */
  | 'text_translation'
  /** 网络搜索节点：知乎全网 / Tavily / Exa / 豆包等多源网络检索 */
  | 'web_search'
  /** 图书小票节点：热敏纸风格小票、借书卡、古籍排版等书目推荐卡片（多模态工具） */
  | 'receipt_printer'
  /** 图书卡片节点：书目元数据与封面填入 HTML 推广卡片模板，浏览器端截图为图片输出（多模态工具） */
  | 'book_card'
  /** 邮票制作节点：锯齿邮票框自由截取，生成带打孔边缘与边框的邮票图片（多模态工具） */
  | 'stamp_cutter'
  /** 抠图节点：AI 抠图移除背景，输出透明通道 PNG 或纯色背景图（多模态工具） */
  | 'image_bg_remove'
  /** 贴纸制作节点：一键抠图移除背景，生成带白边描边与投影的 die-cut 贴纸图片（多模态工具） */
  | 'sticker_maker'
  /** 手账制作节点：多图拼贴排版（拖移/缩放/旋转/图层/随机布局），合成整张手账页图片（多模态工具） */
  | 'journal_maker'
  /** 文本成图节点：输入文字并调整字体/字号/颜色等参数，渲染为图片输出（多模态工具，无需配置） */
  | 'text_image'
  /** 艺术地图生成节点：基于 prettymaps 服务端生成艺术风格地图图片（多模态工具） */
  | 'map_art'
  /** 中国传统纹样检索节点：100 款传统纹样分类浏览/关键词检索/随机浏览（多模态工具） */
  | 'pattern_search'
  /** 中国传统配色节点：742 款中国传统色检索/分类浏览/5色调色板生成器 */
  | 'color_search'
  /** 湿油彩效果节点：图片合成带颜料厚度与湿润高光的湿油彩效果 */
  | 'oil_paint'
  /** 图片处理节点：噪点 / ASCII / 网点 / 抖动（多模态工具） */
  | 'image_process'
  /** 微浮雕高光节点：等高线/纸质浮雕肌理与全息高光反光（多模态工具） */
  | 'emboss_foil'
  /** 玻璃折射节点：长虹/十字格/玻璃砖/雨滴/水波/波浪/锤纹/流动/磨砂等 9 种物理玻璃折射与色散高光（多模态工具） */
  | 'glass_refract'
  /** 杂志排版节点：Pretext 动态无 DOM 避让图文混排，输出高保真杂志风格图片（多模态工具） */
  | 'editorial_layout'
  /** 物理水彩手绘节点：基于 p5.brush 的物理水彩晕染、排线与流场生成艺术（多模态工具） */
  | 'watercolor_brush'
  /** 水墨写意节点：流体动力学水墨晕染、笔触手绘与意境生成（多模态工具） */
  | 'ink_wash'
  /** VuFind 馆藏节点：根据 ISBN 获取索书号（GLAM 工具） */
  | 'vufind_call_number'
  /** 画板智能助手：画板吉祥物专属智能助手（全局单例配置） */
  | 'canvas_assistant';

/**
 * 节点端口类型（输入/输出）：text / image 为当前实际使用的类型，
 * document / audio / video 为未来节点预留，any 表示任意类型（如 AI 对话的任意上级内容）。
 * 类型契约由后端 node_types.py 模板声明（唯一权威），经 node-registry 下发前端做连线校验。
 */
export type NodePortType = 'text' | 'image' | 'document' | 'audio' | 'video' | 'any';

/** AI 对话节点的一条消息 */
export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  /** 是否正在流式输出（展示打字光标） */
  streaming?: boolean;
  /**
   * 首条 user 消息携带的上下文（图书元数据 + 上级节点内容），UI 不展示；
   * 发送时经 toWireChatMessages 展开进 content，随每轮完整历史重发（LLM 模式多轮可见）。
   */
  context?: string;
  /**
   * 本轮用户附带发送的图片（data URL），随消息展示在气泡内，发送时随请求透传。
   */
  images?: string[];
  /**
   * 首条 user 消息携带的上下文图片（上级图片节点的输出，data URL），UI 不展示；
   * 发送时经 toWireChatMessages 并入 images，随每轮完整历史重发（LLM 模式多轮可见）。
   */
  contextImages?: string[];
  /** 注入的结构化上下文块（按上级节点分别独立展示，折叠卡片渲染） */
  contextBlocks?: InjectedContextBlock[];
  /** 该轮回复被用户主动停止（保留已流出的部分，展示「重试」入口） */
  interrupted?: boolean;
  /**
   * 该轮回复的思考过程（模型 reasoning 推理文本，DeepSeek 等端点）。
   * 与回答正文分开存储：UI 折叠展示，不并入 content、不随多轮历史回传。
   */
  reasoning?: string;
  /** Agent 模式中间步骤（工具调用 / 思考状态），附加在 assistant 消息上 */
  agentSteps?: AgentStep[];
  /** Skill Agent 执行产生的文件（agent_file 事件），渲染为下载/预览卡片 */
  files?: AgentFile[];
  /** 本轮装配的 Skill 名（发送时记录，用户气泡下方展示 chips；历史水合轮无此信息） */
  skills?: string[];
  /** 本轮 Token 用量与上下文窗口占比（Skill Agent 模式） */
  tokenUsage?: {
    input?: number;
    output?: number;
    /** 缓存命中输入 token（provider 未上报时为空；与 input 之和为该条全部输入） */
    cacheRead?: number;
    /** 本次新写入缓存 token */
    cacheWrite?: number;
    totalTokens: number;
    contextWindow?: number;
    percent?: number;
  };
}

/** 注入 AI 对话节点的单项上下文块（由各上级节点或图书元数据生成） */
export interface InjectedContextBlock {
  id: string;
  title: string;
  nodeType?: CanvasNodeType;
  text?: string;
  images?: string[];
}

/** AI 对话节点的上下文加载设置（节点内可开关） */
export interface ChatNodeSettings {
  /**
   * 加载连线上游图书元数据作为上下文（无连通时取画布根节点）。
   * 默认值跟随 book_info 连通性：显式设置优先；undefined 时有实际连通的 book_info
   * （直连或连线上游）默认开启，无连通（仅画布根节点兜底）默认关闭（见 execution.ts isBookMetadataEnabled）。
   */
  includeBook?: boolean;
  /** 加载紧随的上一级节点内容作为上下文 */
  includeUpstream: boolean;
  /**
   * 加载紧随上级节点的图片输出（图片上传 / 图像生成节点）作为上下文；
   * 默认开启：旧节点持久化的设置未含该字段，undefined 视为开启。
   */
  includeUpstreamImages?: boolean;
  /**
   * 注入图书封面图作为视觉上下文（镜像图片分析节点的封面传递）；
   * 独立于「继承图书元数据」，开启时解析图书并取封面。默认值跟随 book_info 连通性：
   * 显式设置优先；undefined 时有实际连通的 book_info（直连或连线上游）默认开启，
   * 无连通（仅画布根节点兜底）默认关闭（见 execution.ts isBookCoverEnabled）。
   */
  includeBookCover?: boolean;
  /**
   * 节点内手动选择的模型名（服务商 /models 列表，默认 = 节点配置的默认模型）；
   * 仅 LLM 模式生效。undefined = 跟随节点配置。
   */
  modelOverride?: string;
  /**
   * 节点内手动覆盖的 Base URL（LLM 模式生效；undefined = 跟随节点配置的 Base URL）。
   * 用于运行时切换不同 LLM 服务端点。
   */
  baseUrlOverride?: string;
  /**
   * 节点内手动覆盖的 API Key（LLM 模式生效；undefined = 跟随节点配置的 API Key）。
   * 用于运行时切换不同 LLM 服务的认证凭据。
   */
  apiKeyOverride?: string;
  /**
   * 节点内手动选择的 FastClaw Agent 配置 id（全部启用 agent 列表，默认 = 节点配置绑定的 Agent）；
   * 仅 Agent 模式生效。undefined = 跟随节点配置。
   */
  agentOverride?: number;
  /**
   * 节点「思考」开关（'on'=启用思考、'off'=关闭）；仅 Skill Agent 模式生效，
   * 随请求透传为 pi --thinking 参数。undefined/空 = 跟随模型默认。
   * 兼容旧设置：历史档位字符串（minimal..max）仍由后端透传。
   */
  piThinking?: string;
}

/** 可执行节点（图片分析 / 提示词生成 / 图像生成）的运行设置（节点内可开关） */
export interface NodeRunSettings {
  /**
   * 包含图书元数据（元数据文本）：关闭时不注入元数据文本；开启时直接连线优先，未连线时注入连线上游图书元数据，无连通时注入画布根节点。
   * 默认值跟随 book_info 连通性：显式设置优先；undefined 时有实际连通的 book_info
   * （直连或连线上游）默认开启，无连通（仅画布根节点兜底）默认关闭（见 execution.ts isBookMetadataEnabled）。
   */
  includeBook?: boolean;
  /**
   * 注入图书封面图作为图生图参考（独立于「包含图书元数据」，与 AI 对话节点同口径；
   * 开启时解析图书并取封面，直连/兜底解析与元数据一致）。默认值跟随 book_info 连通性：
   * 显式设置优先；undefined 时有实际连通的 book_info（直连或连线上游）默认开启，
   * 无连通（仅画布根节点兜底）默认关闭（见 execution.ts isBookCoverEnabled）。
   */
  includeBookCover?: boolean;
  /** 图像生成节点专属：输出尺寸（如 1K/2K/3K/4K；未设置不上送，由模型/服务端决定） */
  imageSize?: string;
  /** 图像生成节点专属：宽高比（如 1:1/16:9；未设置不上送） */
  imageRatio?: string;
  /**
   * 节点内手动选择的模型名（服务商 /models 列表，默认 = 节点配置的默认模型）；
   * 仅 LLM 模式生效。undefined = 跟随节点配置。
   */
  modelOverride?: string;
  /**
   * 节点内手动覆盖的 Base URL（LLM 模式生效；undefined = 跟随节点配置的 Base URL）。
   * 用于运行时切换不同 LLM 服务端点。
   */
  baseUrlOverride?: string;
  /**
   * 节点内手动覆盖的 API Key（LLM 模式生效；undefined = 跟随节点配置的 API Key）。
   * 用于运行时切换不同 LLM 服务的认证凭据。
   */
  apiKeyOverride?: string;
}

/** 节点模板（后端 node_types.py 定义，经 node-registry 下发） */
export interface NodeTemplate {
  type: CanvasNodeType;
  name: string;
  description: string;
  /** 模板类别：input（输入）/ analysis（分析）/ generate（生成）/ output（输出）/ tool（文本工具）/ multimodal（多模态工具）/ glam（GLAM 工具） */
  category: 'input' | 'analysis' | 'generate' | 'output' | 'tool' | 'multimodal' | 'glam';
  /** 是否需要 llm/agent 配置（false 为基础节点，画板直接可用） */
  configurable: boolean;
  /** 输出类型：该模板产出什么（连线类型匹配校验用） */
  output_type?: NodePortType;
  /**
   * 复合输出类型：一个模板可同时产出多种类型（如纹样节点同时输出图片与文本），
   * 连线类型匹配按「命中任一」判断；缺省时等于 [output_type]。
   */
  output_types?: NodePortType[];
  /** 接受的输入类型列表：连线类型匹配校验用（空 = 不接受上游输入） */
  input_types?: NodePortType[];
}

/** 节点配置（节点模板的一个具体可执行实例 = 画板「+」菜单中的节点变体） */
export interface NodeConfig {
  id: number;
  node_type: CanvasNodeType;
  name: string;
  /** 可选自定义分组（画板「+」菜单分组展示）；空值按模板类型分组 */
  group?: string | null;
  /** 自定义分组排序序号（同组共享；0 表示未排序，按首见顺序回退） */
  group_order?: number;
  llm_config_id: number | null;
  prompt_id: number | null;
  agent_config_id: number | null;
  skill_agent_config_id: number | null;
  llm_config_name: string | null;
  prompt_name: string | null;
  agent_config_name: string | null;
  skill_agent_config_name: string | null;
  /** 绑定 agent 的 FastClaw 真实名字（如 "Xulei"） */
  agent_config_agent_name?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface NodeConfigPayload {
  node_type: CanvasNodeType;
  name: string;
  group?: string | null;
  llm_config_id: number | null;
  prompt_id: number | null;
  agent_config_id: number | null;
  skill_agent_config_id: number | null;
  is_active?: boolean;
}

/** 节点注册表（画板「+」菜单数据源） */
export interface NodeRegistry {
  templates: NodeTemplate[];
  /** 启用的节点配置变体（含生效模式与可读名） */
  configs: RegistryNodeConfig[];
}

export interface RegistryNodeConfig {
  id: number;
  node_type: CanvasNodeType;
  name: string;
  /** 可选自定义分组（画板「+」菜单分组展示） */
  group?: string | null;
  /** 自定义分组排序序号 */
  group_order?: number;
  mode: 'llm' | 'agent' | 'skill_agent';
  agent_name?: string | null;
  skill_agent_config_name?: string | null;
  llm_config_name?: string | null;
  is_active: boolean;
}

export interface AppSetting {
  id: number;
  key: string;
  value: string;
  description: string;
  updated_at: string;
  /** 敏感设置项（如 API Key）：值为掩码，明文永不回传；留空保存表示不修改 */
  sensitive?: boolean;
}

export interface AppSettingPayload {
  key: string;
  value: string;
  description: string;
}

/** 管理后台创建/修改用户的请求体 */
export interface UserPayload {
  username: string;
  password: string;
  role: 'admin' | 'user';
  is_active: boolean;
}

/* ===================================================================== */
/* 用户通用标注（打标 1-5 星与私有备注）                                     */
/* ===================================================================== */

export interface UserAnnotation {
  resource_type: 'bifrost_prompt' | 'bifrost_skill';
  resource_id: string;
  rating: number;
  note: string;
  tags?: string[];
  is_public?: boolean;
}

export interface UserAnnotationPayload {
  resource_type: 'bifrost_prompt' | 'bifrost_skill';
  resource_id: string;
  rating?: number;
  note?: string;
  tags?: string[];
  is_public?: boolean;
}

/** 团队公开经验与备忘 */
export interface PublicNote {
  user_id: number;
  username: string;
  display_name: string;
  note: string;
  updated_at: string | null;
}

/* ===================================================================== */
/* Bifrost 提示词（Prompt Repository 代理）                               */
/* ===================================================================== */

/** Bifrost 文件夹（官方数据，经后端代理） */
export interface BifrostFolder {
  id: string;
  name: string;
  description?: string | null;
  prompts_count?: number;
  created_at?: string | null;
  updated_at?: string | null;
}

/** Bifrost 提示词（紧凑结构：正文文本由 latest_version 提取，预览图来自本地元数据） */
export interface BifrostPrompt {
  id: string;
  name: string;
  folder_id: string | null;
  folder_name?: string | null;
  /** 从最新版本 messages 提取的正文文本 */
  content: string;
  /** 本地预览图访问路径（未上传时为 null） */
  preview_image: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  version_number?: number | null;
  commit_message?: string | null;
  /** 当前用户打标星级（1-5，0 为未打标） */
  user_rating?: number;
  /** 当前用户私有备注 */
  user_note?: string;
  /** 当前用户打标标签 */
  user_tags?: string[];
}

/** 提示词检索节点：选用一条提示词后写入节点的数据 */
export interface PromptSelection {
  promptId: string;
  name?: string;
  content?: string;
  imageUrl?: string | null;
  userRating?: number;
  userNote?: string;
  userTags?: string[];
}

/* ===================================================================== */
/* Skill（Skill Agent / Skill 检索节点）                                  */
/* ===================================================================== */

/** 已安装到用户工作区的 skill（含 SKILL.md 元数据 + 文件树） */
export interface InstalledSkill {
  name: string;
  description: string;
  body: string;
  /** 工作区内相对路径（如 skills/my-skill） */
  path: string;
  /** 文件树（相对路径列表） */
  files: string[];
  /** 用户私有备注 / 全局兼容备注 */
  note?: string;
  user_rating?: number;
  user_note?: string;
  user_tags?: string[];
}

/** Admin 端：Bifrost Skill（本地缓存 + 远端未缓存合并浏览；Bifrost 可达时富化远端版本信息）
 *  列表响应已瘦身：body/files 仅详情接口（GET /api/admin/bifrost-skills/:name）返回。 */
export interface CachedBifrostSkill {
  name: string;
  description: string;
  /** SKILL.md 正文（仅详情接口返回） */
  body?: string;
  /** 文件树（相对路径列表；仅详情接口返回，未缓存时为空） */
  files?: string[];
  /** 是否已缓存到本地共享区（false = 仅存在于远端仓库，点「同步最新」即可下载缓存） */
  cached?: boolean;
  /** 本地缓存时记录的远端版本号（下载/同步时刻写入 .bifrost-cache.json；旧缓存或远端目录不可达时为空） */
  cached_version?: string;
  /** 远端文件数 */
  file_count?: number;
  /** 本地共享包目录修改时间（unix 秒；未缓存时为 null） */
  updated_at?: number | null;
  /** 远端最新版本（Bifrost 可达时富化） */
  latest_version?: string;
  license?: string;
  compatibility?: string;
  remote_updated_at?: string | null;
  /** 本地示例图访问路径（未上传时为 null） */
  preview_image?: string | null;
  /** 用户私有备注 / 全局兼容备注 */
  note?: string;
  user_rating?: number;
  user_note?: string;
  user_tags?: string[];
  /** 全局统一标准分类（Admin 管控） */
  tags?: string[];
  /** 全局标星总人数 */
  star_count?: number;
  /** 个人备忘公开状态 */
  is_public?: boolean;
  /** 团队公开经验与备忘列表 */
  public_notes?: PublicNote[];
}

/** Bifrost Skills 仓库中的 skill（检索结果） */
export interface BifrostSkill {
  id: string;
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  /** SKILL.md 正文（不含 frontmatter） */
  skill_md_body?: string;
  latest_version?: string;
  file_count?: number;
  files?: { path: string }[];
  created_at?: string;
  updated_at?: string;
  /** 本地示例图访问路径（未上传时为 null） */
  preview_image?: string | null;
  /** 用户私有备注 / 全局兼容备注 */
  note?: string;
  user_rating?: number;
  user_note?: string;
  user_tags?: string[];
  /** 全局统一标准分类（Admin 管控） */
  tags?: string[];
  /** 全局标星总人数 */
  star_count?: number;
  /** 个人备忘公开状态 */
  is_public?: boolean;
  /** 团队公开经验与备忘列表 */
  public_notes?: PublicNote[];
}

/** Skill 检索节点：选用一个 skill 后写入节点的数据 */
export interface SkillSelection {
  /** skill 名称（工作区目录名） */
  name: string;
  description?: string;
  /** SKILL.md 正文 */
  body?: string;
  /** 工作区内相对路径（如 skills/my-skill） */
  path?: string;
  /** 文件树（相对路径列表） */
  files?: string[];
  /** 来源：bifrost / upload */
  source?: 'bifrost' | 'upload';
  /** 用户私有备注 */
  note?: string;
  userRating?: number;
  userNote?: string;
  userTags?: string[];
  tags?: string[];
  starCount?: number;
  star_count?: number;
  isPublic?: boolean;
  is_public?: boolean;
  public_notes?: PublicNote[];
}

/** Skill Agent 执行产生的文件（agent_file 事件） */
export interface AgentFile {
  url: string;
  name: string;
  mime: string;
  size: number;
  path: string;
  /**
   * 服务端文件是否仍存在（仅 /chat/files AI 产物列表携带；
   * manifest 历史条目对应文件被删除时为 false，面板侧过滤不展示）
   */
  exists?: boolean;
  /**
   * 文件修改时间（unix 毫秒；仅 /chat/files AI 产物列表携带，
   * agent_file 事件与 FastClaw 会话文件列表不带；工作区文件抽屉按此倒序展示）
   */
  mtimeMs?: number;
  /**
   * 是否可点击预览/下载（缺省 true）。false = 密钥/装配敏感文件（.env*、.pi-agent 下的
   * models.json/settings.json/web-search.json/auth.json 等）：在「全部文件」树中
   * 仅展示文件名与目录结构，skill-files 下载层同样拒绝。
   */
  previewable?: boolean;
  /** true = 目录软链占位节点（「全部文件」完整清单：仅展示目录名，不穿透目标内容） */
  isDir?: boolean;
  /** true = 条目本身是符号链接（指向工作区外的文件软链 / 悬空软链仅展示名字） */
  link?: boolean;
}
