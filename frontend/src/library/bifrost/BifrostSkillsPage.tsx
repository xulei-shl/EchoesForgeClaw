import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Boxes,
  CheckSquare,
  CircleAlert,
  Download,
  FileText,
  FolderTree,
  Image as ImageIcon,
  Loader2,
  PlusCircle,
  RefreshCw,
  Search,
  Square,
  StickyNote,
  X,
} from 'lucide-react';
import { Navbar } from '../../shared/components/layout/Navbar';
import { bifrostService } from '../../shared/services/bifrost';
import type { CachedBifrostSkill, PublicNote, SkillSelection } from '../../shared/types';
import { Button } from '../../shared/components/ui/Button';
import { Card } from '../../shared/components/ui/Card';
import { Badge } from '../../shared/components/ui/Badge';
import { Drawer } from '../../shared/components/ui/Drawer';
import { Input } from '../../shared/components/ui/Input';
import { Select } from '../../shared/components/ui/Select';
import { RatingStars } from '../../shared/components/ui/RatingStars';
import { NoteEditModal } from '../../shared/components/ui/NoteEditModal';
import { MarkdownViewer } from '../../shared/components/ui/MarkdownViewer';
import { useFeedback } from '../../shared/components/ui/FeedbackProvider';
import { SkillFileTree } from '../../shared/components/ui/SkillFileTree';
import { SkillPreviewPanel } from '../../shared/components/ui/SkillPreviewPanel';
import { ViewToggle, type ViewMode } from '../../shared/components/ui/ViewToggle';
import { useAuth } from '../../shared/stores/authStore';
import { useBifrostSkills } from './useBifrostSkills';
import { SkillAnnotationPanel } from './SkillAnnotationPanel';
import { formatLoadError } from './formatLoadError';

type DetailTab = 'preview' | 'doc' | 'files';

const VIEW_DEFAULT: ViewMode = 'list';
const VIEW_STORAGE_KEY = 'bf-skills-view';

export const BifrostSkillsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useFeedback();
  const { user } = useAuth();
  const isLoggedIn = Boolean(user);

  // 仅首帧读取一次 URL（刷新/分享恢复筛选），首屏直接按该条件拉取
  const initialRef = useRef<{ q: string; rating: string; tag: string; view: ViewMode } | null>(null);
  if (initialRef.current === null) {
    let storedView: ViewMode | null = null;
    try {
      const v = localStorage.getItem(VIEW_STORAGE_KEY);
      if (v === 'grid' || v === 'list') storedView = v;
    } catch {}
    const viewParam = searchParams.get('view');
    initialRef.current = {
      q: searchParams.get('q') ?? '',
      rating: searchParams.get('rating') ?? '',
      tag: searchParams.get('tag') ?? '',
      view: viewParam === 'grid' || viewParam === 'list' ? viewParam : storedView ?? VIEW_DEFAULT,
    };
  }
  const initial = initialRef.current;

  const {
    items: skills,
    setItems: setSkills,
    filteredItems,
    total,
    loading,
    isRefreshing,
    loadingMore,
    hasMore,
    error,
    q,
    setQ,
    ratingFilter,
    setRatingFilter,
    tagFilter,
    setTagFilter,
    availableTags,
    sentinelRef,
    load,
    updateRating: handleUpdateRating,
    saveNote: handleSaveNote,
  } = useBifrostSkills({
    initial: {
      q: initial.q,
      ratingFilter: initial.rating,
      tagFilter: initial.tag,
    },
  });

  const [downloadingName, setDownloadingName] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>(initial.view);

  const handleViewModeChange = (nextMode: ViewMode) => {
    setViewMode(nextMode);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, nextMode);
    } catch {}
  };

  // 多选集合：存储选中的 skill name
  const [selectedNames, setSelectedNames] = useState<Set<string>>(new Set());

  const [detail, setDetail] = useState<CachedBifrostSkill | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('preview');
  const [visitedTabs, setVisitedTabs] = useState<Set<DetailTab>>(() => new Set<DetailTab>(['preview']));
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [editingNoteTarget, setEditingNoteTarget] = useState<CachedBifrostSkill | null>(null);

  // 完整详情缓存（SKILL.md 正文 + 文件树），避免每次打开都重新请求
  const detailCacheRef = useRef(new Map<string, CachedBifrostSkill>());
  const detailRequestRef = useRef(0);
  const detailOpenRef = useRef(false);

  // 手动刷新独立追踪：与搜索/筛选自动重载区分，保证同一时刻只有一个视觉指示器
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    if (manualRefreshing) return;
    setManualRefreshing(true);
    try {
      detailCacheRef.current.clear();
      await load(true);
    } finally {
      setManualRefreshing(false);
    }
  }, [load, manualRefreshing]);

  // 视图状态与 URL 双向同步（刷新不丢、链接可分享、前进/后退有效）
  const filterParams = useMemo(() => {
    const params = new URLSearchParams();
    const trimmedQ = q.trim();
    if (trimmedQ) params.set('q', trimmedQ);
    if (ratingFilter) params.set('rating', ratingFilter);
    if (tagFilter) params.set('tag', tagFilter);
    if (viewMode !== VIEW_DEFAULT) params.set('view', viewMode);
    return params.toString();
  }, [q, ratingFilter, tagFilter, viewMode]);

  // 双向同步：本地状态变化 → replace 写入 URL；浏览器前进/后退导致 URL 变化 → 回填本地状态
  const prevFilterRef = useRef(filterParams);
  const prevSearchRef = useRef(searchParams.toString());

  useEffect(() => {
    const current = searchParams.toString();
    const stateChanged = filterParams !== prevFilterRef.current;
    const urlChanged = current !== prevSearchRef.current;

    if (stateChanged && filterParams !== current) {
      setSearchParams(new URLSearchParams(filterParams), { replace: true });
    } else if (urlChanged && current !== filterParams) {
      const params = new URLSearchParams(current);
      setQ(params.get('q') ?? '');
      setRatingFilter(params.get('rating') ?? '');
      setTagFilter(params.get('tag') ?? '');
      const view = params.get('view');
      setViewMode(view === 'grid' || view === 'list' ? view : VIEW_DEFAULT);
    }

    prevFilterRef.current = filterParams;
    if (urlChanged) prevSearchRef.current = current;
  }, [filterParams, searchParams, setSearchParams, setQ, setRatingFilter, setTagFilter, setViewMode]);

  const hasActiveFilters = Boolean(q.trim() || ratingFilter || tagFilter);
  const clearFilters = () => {
    setQ('');
    setRatingFilter('');
    setTagFilter('');
  };

  const selectDetailTab = useCallback((tab: DetailTab) => {
    setDetailTab(tab);
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  }, []);

  const closeDetail = useCallback(() => {
    detailOpenRef.current = false;
    detailRequestRef.current += 1;
    setDetail(null);
    setDetailError('');
    setDetailLoading(false);
  }, []);

  /** 打开详情弹窗并补齐完整 SKILL.md 与文件树（带缓存与请求竞态保护） */
  const openDetail = useCallback(async (s: CachedBifrostSkill) => {
    if (!detailOpenRef.current) {
      // 从列表首次打开：回到示例图 Tab；抽屉内左右切篇时保留用户当前 Tab
      detailOpenRef.current = true;
      setDetailTab('preview');
      setVisitedTabs(new Set<DetailTab>(['preview']));
    }
    setDetailError('');

    const cached = detailCacheRef.current.get(s.name);
    if (cached) {
      // 命中缓存也要作废在途请求，避免旧请求失败时把错误提示写到当前已就绪的详情上
      detailRequestRef.current += 1;
      // 列表侧实时字段（评分/备注/标签）优先，内容字段（正文/文件树/示例图）复用缓存
      setDetail({
        ...cached,
        ...s,
        body: cached.body ?? s.body,
        files: cached.files ?? s.files,
        preview_image: cached.preview_image ?? s.preview_image,
        public_notes: cached.public_notes ?? s.public_notes,
      });
      setDetailLoading(false);
      return;
    }

    setDetail(s);
    const req = ++detailRequestRef.current;
    setDetailLoading(true);
    try {
      const full = await bifrostService.getSkillDetail(s.name);
      if (req !== detailRequestRef.current) return;
      detailCacheRef.current.set(s.name, full as CachedBifrostSkill);
      setDetail((prev) => (prev && prev.name === s.name ? { ...prev, ...full } : prev));
    } catch (e: any) {
      if (req !== detailRequestRef.current) return;
      setDetailError(formatLoadError(e, '完整详情加载失败，当前仅展示列表缓存信息'));
    } finally {
      if (req === detailRequestRef.current) setDetailLoading(false);
    }
  }, []);

  /** 打包下载 ZIP */
  const handleDownloadZip = async (skillName: string) => {
    if (downloadingName) return;
    setDownloadingName(skillName);
    try {
      showToast(`正在打包下载「${skillName}」...`, { type: 'info' });
      await bifrostService.downloadSkillZip(skillName);
      showToast(`「${skillName}.zip」下载完成`, { type: 'success' });
    } catch (e: any) {
      showToast(e?.message || '下载失败，请重试', { type: 'error' });
    } finally {
      setDownloadingName(null);
    }
  };

  /** 切换多选状态 */
  const toggleSelect = (skillName: string) => {
    setSelectedNames((prev) => {
      const next = new Set(prev);
      if (next.has(skillName)) next.delete(skillName);
      else next.add(skillName);
      return next;
    });
  };

  /** 模态框保存打标、备注与公开状态 */
  const onSaveNoteModal = useCallback(
    async (rating: number, note: string, _tags: string[], isPublic?: boolean) => {
      if (!editingNoteTarget) return;
      const targetName = editingNoteTarget.name;
      setDetail((prev) =>
        prev && prev.name === targetName
          ? { ...prev, user_rating: rating, user_note: note, note, is_public: isPublic }
          : prev
      );
      await handleSaveNote(targetName, rating, note, isPublic);
      setEditingNoteTarget(null);
    },
    [editingNoteTarget, handleSaveNote]
  );

  // 稳定回调：避免父组件每次重渲染都向 SkillAnnotationPanel 传入新函数引用
  const detailName = detail?.name;
  const handleDetailAnnotationChange = useCallback(
    (annot: { rating: number; note: string; isPublic: boolean }) => {
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              user_rating: annot.rating,
              user_note: annot.note,
              note: annot.note,
              is_public: annot.isPublic,
            }
          : prev
      );
      if (!detailName) return;
      setSkills((prev) =>
        prev.map((s) =>
          s.name === detailName
            ? {
                ...s,
                user_rating: annot.rating,
                user_note: annot.note,
                note: annot.note,
                is_public: annot.isPublic,
              }
            : s
        )
      );
    },
    [detailName, setSkills]
  );

  const handleDetailTagsChange = useCallback(
    (newTags: string[]) => {
      setDetail((prev) => (prev ? { ...prev, tags: newTags } : prev));
      if (!detailName) return;
      setSkills((prev) => prev.map((s) => (s.name === detailName ? { ...s, tags: newTags } : s)));
    },
    [detailName, setSkills]
  );

  const handleDetailPublicNotesChange = useCallback(
    (notes: PublicNote[]) => {
      setDetail((prev) => (prev ? { ...prev, public_notes: notes } : prev));
      if (!detailName) return;
      const cached = detailCacheRef.current.get(detailName);
      if (cached) detailCacheRef.current.set(detailName, { ...cached, public_notes: notes });
    },
    [detailName]
  );

  // 当前详情在筛选结果中的索引，用于抽屉内上一条/下一条连续检视
  const detailIndex = useMemo(() => {
    if (!detail) return -1;
    return filteredItems.findIndex((s) => s.name === detail.name);
  }, [detail, filteredItems]);

  const hasPrev = detailIndex > 0;
  const hasNext = detailIndex >= 0 && detailIndex < filteredItems.length - 1;

  const handlePrev = useCallback(() => {
    if (detailIndex > 0) {
      const prevSkill = filteredItems[detailIndex - 1];
      void openDetail(prevSkill);
    }
  }, [detailIndex, filteredItems, openDetail]);

  const handleNext = useCallback(() => {
    if (detailIndex >= 0 && detailIndex < filteredItems.length - 1) {
      const nextSkill = filteredItems[detailIndex + 1];
      void openDetail(nextSkill);
    }
  }, [detailIndex, filteredItems, openDetail]);

  /** 全选/取消已加载项 */
  const handleToggleSelectAll = () => {
    const skillNames = filteredItems.map((s) => s.name);
    const allInList = skillNames.length > 0 && skillNames.every((n) => selectedNames.has(n));
    setSelectedNames((prev) => {
      const next = new Set(prev);
      if (allInList) {
        skillNames.forEach((n) => next.delete(n));
      } else {
        skillNames.forEach((n) => next.add(n));
      }
      return next;
    });
  };

  /** 一键在画板创建 Skill 检索节点并载入选中项 */
  const handleLoadSkillsToCanvas = (targetSkills: CachedBifrostSkill[]) => {
    if (!targetSkills.length) {
      showToast('请先选择至少一个 Skill', { type: 'warning' });
      return;
    }
    try {
      const skillSelections: SkillSelection[] = targetSkills.map((s) => ({
        name: s.name,
        description: s.description,
        body: s.body,
        path: `skills/${s.name}`,
        files: Array.isArray(s.files) ? s.files.map((f: any) => (typeof f === 'string' ? f : f.path)) : [],
        source: 'bifrost',
        note: s.user_note || s.note,
        userRating: s.user_rating,
        userNote: s.user_note || s.note,
        userTags: s.tags || s.user_tags,
        tags: s.tags,
        star_count: s.star_count,
        is_public: s.is_public,
        public_notes: s.public_notes,
      }));

      const payload = {
        type: 'skill_search',
        data: {
          skillSelections,
        },
      };
      sessionStorage.setItem('bf-canvas-node-import', JSON.stringify(payload));
      showToast(`正在前往画板载入 ${targetSkills.length} 个 Skill...`, { type: 'info' });
      navigate('/bookplate');
    } catch {
      showToast('暂存 Skill 信息失败', { type: 'error' });
    }
  };

  // 批量载入所选的 Skills
  const selectedSkills = useMemo(() => {
    return skills.filter((s) => selectedNames.has(s.name));
  }, [skills, selectedNames]);

  const formatDate = (t?: number | string | null) => {
    if (t == null) return '';
    const d = typeof t === 'number' ? new Date(t * 1000) : new Date(t);
    if (isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${h}:${min}`;
  };

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* 顶部标题栏 */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 border-b border-paper-grid pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <Boxes size={24} className="text-accent" />
              <h1 className="font-serif text-2xl font-bold text-ink">Bifrost Skills</h1>
            </div>
            <p className="text-sm text-ink-light font-sans mt-1">
              浏览与检索所有可用技能，支持多选批量载入画板、星级打标与备注、一键打包 ZIP 下载
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* 批量载入画板按钮（仅登录用户可用；常驻占位避免出现/消失引起标题栏跳动） */}
            {isLoggedIn && (
              <div
                aria-hidden={selectedNames.size === 0}
                className={`transition-[opacity,translate] duration-200 ease-out ${
                  selectedNames.size > 0 ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-2 pointer-events-none'
                }`}
              >
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleLoadSkillsToCanvas(selectedSkills)}
                  disabled={selectedNames.size === 0}
                  tabIndex={selectedNames.size === 0 ? -1 : undefined}
                  className="flex items-center justify-center gap-1.5 shadow-sm min-w-[7.5rem]"
                >
                  <PlusCircle size={14} />
                  载入画板 (<span className="tabular-nums font-mono">{selectedNames.size}</span>)
                </Button>
              </div>
            )}

            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleRefresh()}
              disabled={manualRefreshing}
              aria-busy={manualRefreshing || undefined}
              title="刷新（强制获取最新信息）"
              className="flex items-center gap-1.5"
            >
              <RefreshCw size={14} className={manualRefreshing ? 'animate-spin' : ''} />
              刷新
            </Button>
          </div>
        </div>

        {/* 筛选与批量控制栏 */}
        <div className="flex items-center gap-3 mb-6 flex-wrap">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search
              size={15}
              strokeWidth={1.5}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none"
            />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索 Skill 名称或功能描述…"
              aria-label="搜索 Skill"
              className="pl-9 pr-9"
            />
            {isRefreshing && !manualRefreshing ? (
              <Loader2
                size={14}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-accent animate-spin pointer-events-none"
                aria-hidden="true"
              />
            ) : q ? (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="清除搜索词"
                title="清除搜索词"
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-faint hover:text-ink hover:bg-paper-grid/40 active:scale-[0.96] transition-[color,background-color,scale] duration-150"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          {/* 打标筛选（按星级/备注，仅登录用户有个人标注时展示） */}
          {isLoggedIn && (
            <Select
              value={ratingFilter}
              onChange={(val) => setRatingFilter(val)}
              className="w-36"
              options={[
                { label: '全部打标', value: '' },
                { label: '★ 5 星', value: '5' },
                { label: '★ 4 星及以上', value: '4+' },
                { label: '★ 3 星及以上', value: '3+' },
                { label: '已打标', value: 'rated' },
                { label: '未打标', value: 'unrated' },
                { label: '仅有备注', value: 'noted' },
              ]}
            />
          )}

          <Select
            value={tagFilter}
            onChange={(val) => setTagFilter(val)}
            className="w-36"
            searchPlaceholder="搜索标签…"
            options={[
              { label: '全部标签', value: '' },
              ...availableTags.map((t) => ({ label: `#${t}`, value: t })),
            ]}
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="h-9 px-2 rounded-md text-sm text-accent hover:text-accent-hover hover:bg-accent/5 font-sans active:scale-[0.96] transition-[color,background-color,scale] duration-150"
            >
              清除筛选
            </button>
          )}

          {/* 页面多选控制与视图切换 */}
          <div className="flex items-center gap-3 ms-auto flex-wrap">
            <div className="flex items-center gap-2">
              {isLoggedIn && (
                <>
                  <button
                    type="button"
                    disabled={filteredItems.length === 0}
                    onClick={handleToggleSelectAll}
                    aria-pressed={filteredItems.length > 0 && filteredItems.every((s) => selectedNames.has(s.name))}
                    className={`h-7 px-1 rounded-md text-xs font-sans flex items-center gap-1 transition-[color,background-color,scale] duration-150 ${
                      filteredItems.length === 0
                        ? 'text-ink-faint/50 cursor-not-allowed'
                        : 'text-ink-light hover:text-accent hover:bg-accent/5 active:scale-[0.96]'
                    }`}
                  >
                    {filteredItems.length > 0 && filteredItems.every((s) => selectedNames.has(s.name)) ? (
                      <>
                        <CheckSquare size={14} key="checked" className="icon-pop text-accent" /> 取消全选
                      </>
                    ) : (
                      <>
                        <Square size={14} key="unchecked" className="icon-pop" /> 全选已载入
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedNames(new Set())}
                    disabled={selectedNames.size === 0}
                    aria-hidden={selectedNames.size === 0}
                    tabIndex={selectedNames.size === 0 ? -1 : undefined}
                    className={`h-7 px-1 rounded-md text-xs text-ink-faint hover:text-error font-sans active:scale-[0.96] transition-[opacity,color,scale] duration-150 ${
                      selectedNames.size > 0 ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    清空已选
                  </button>
                </>
              )}

              <span className="text-xs text-ink-faint font-sans ml-1">
                共 <span className="tabular-nums font-mono text-ink font-medium">{total}</span> 个 Skill
              </span>
            </div>
            <ViewToggle mode={viewMode} onChange={handleViewModeChange} />
          </div>
        </div>

        {/* 无障碍状态播报（单一 live region） */}
        <div className="sr-only" role="status" aria-live="polite">
          {loading
            ? '正在加载技能'
            : isRefreshing
              ? '正在更新技能列表'
              : loadingMore
                ? '正在加载更多技能'
                : `${filteredItems.length} 条结果`}
        </div>

        {/* 加载骨架屏（严格匹配真实卡片布局，避免加载完成跳动；空列表重试期间同样展示） */}
        {skills.length === 0 && (loading || isRefreshing) && (
          <div aria-hidden="true">
            {viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4.5">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="p-4 rounded-[20px] border border-dashed border-paper-grid bg-node-bg animate-pulse">
                    <div className="h-5 w-2/5 rounded bg-paper-grid/50" />
                    <div className="mt-2 h-5 flex items-center justify-between">
                      <div className="h-4 w-20 rounded bg-paper-grid/30" />
                      <div className="h-3 w-14 rounded bg-paper-grid/25" />
                    </div>
                    <div className="mt-2 h-9 space-y-1.5">
                      <div className="h-3.5 w-full rounded bg-paper-grid/30" />
                      <div className="h-3.5 w-4/5 rounded bg-paper-grid/25" />
                    </div>
                    <div className="mt-2 h-6 flex items-center justify-between">
                      <div className="h-4 w-14 rounded bg-paper-grid/25" />
                      <div className="h-4 w-12 rounded bg-paper-grid/25" />
                    </div>
                    <div className="mt-2 pt-2.5 border-t border-paper-grid/40 flex items-center justify-between">
                      <div className="h-3 w-20 rounded bg-paper-grid/25" />
                      <div className="h-7 w-16 rounded bg-paper-grid/30" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="p-3 rounded-xl border border-dashed border-paper-grid bg-node-bg flex items-center gap-3.5 animate-pulse">
                    <div className="w-5 h-5 rounded bg-paper-grid/40 shrink-0" />
                    <div className="w-48 sm:w-56 shrink-0 space-y-1.5">
                      <div className="w-32 h-4 rounded bg-paper-grid/50" />
                      <div className="w-24 h-3.5 rounded bg-paper-grid/35" />
                      <div className="w-20 h-3 rounded bg-paper-grid/25" />
                    </div>
                    <div className="flex-1 h-3.5 rounded bg-paper-grid/30 hidden md:block" />
                    <div className="w-20 h-6 rounded bg-paper-grid/30 shrink-0" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 错误提示（首屏失败：就地持久化并可重试） */}
        {error && skills.length === 0 && (
          <Card className="py-12 flex flex-col items-center gap-3 text-center" role="alert">
            <span className="flex items-center gap-1.5 text-sm text-error font-sans">
              <CircleAlert size={15} />
              {error}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void handleRefresh()} isLoading={manualRefreshing}>
              重新加载
            </Button>
          </Card>
        )}

        {/* 已有内容时的刷新失败：保留旧列表，就地提示并可重试 */}
        {error && skills.length > 0 && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-error/30 bg-error/5 text-xs text-error font-sans"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <CircleAlert size={14} className="shrink-0" />
              <span className="truncate">{error}</span>
            </span>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              className="shrink-0 underline underline-offset-2 hover:no-underline transition-colors"
            >
              重试
            </button>
          </div>
        )}

        {/* Skills 内容区（网格 vs 高密度列表） */}
        {(skills.length > 0 || (!loading && !isRefreshing && !error)) && (
          <div aria-busy={loading || isRefreshing || loadingMore || undefined}>
            {filteredItems.length === 0 ? (
              <Card className="py-16 flex flex-col items-center gap-3 text-center">
                <Boxes size={40} strokeWidth={1} className="text-ink-faint" />
                <p className="font-serif text-base text-ink">没有找到匹配的 Skill</p>
                <p className="text-sm text-ink-light font-sans">
                  {hasActiveFilters ? '尝试调整或清除搜索条件' : '暂无可用 Skills'}
                </p>
                {hasActiveFilters && (
                  <Button variant="secondary" size="sm" onClick={clearFilters} className="mt-1">
                    清除筛选条件
                  </Button>
                )}
              </Card>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4.5">
                {filteredItems.map((s) => {
                  const isChecked = selectedNames.has(s.name);
                  const isDownloading = downloadingName === s.name;
                  const noteText = s.user_note || s.note;
                  const isCached = s.cached !== false;

                  return (
                    <Card
                      key={s.name}
                      className={`p-4 rounded-[20px] transition-[border-color,background-color,translate] duration-200 ease-out flex flex-col group relative ${
                        isChecked
                          ? 'border-accent ring-1 ring-accent/30 bg-accent-surface/10'
                          : 'hover:border-accent/40 hover:shadow-md hover:-translate-y-0.5'
                      }`}
                    >
                      {/* 第 1 行：主标题纯享行（复选框 + 名称，单行截断，不换行） */}
                      <div className="flex items-center gap-2">
                        {isLoggedIn && (
                          <button
                            type="button"
                            onClick={() => toggleSelect(s.name)}
                            aria-label={isChecked ? `取消选择 ${s.name}` : `选择 ${s.name}`}
                            aria-pressed={isChecked}
                            className="relative h-7 w-7 -ml-1 flex items-center justify-center rounded-md hover:bg-paper-grid/40 active:scale-[0.96] after:absolute after:-inset-1 after:content-[''] transition-[background-color,color,scale] duration-150 ease-out shrink-0"
                            title={isChecked ? '取消选择' : '勾选此项'}
                          >
                            {isChecked ? (
                              <CheckSquare key="checked" size={16} className="icon-pop text-accent" />
                            ) : (
                              <Square key="unchecked" size={16} className="icon-pop text-ink-faint group-hover:text-ink-light" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          className="flex-1 min-w-0 text-left cursor-pointer"
                          onClick={() => void openDetail(s)}
                          title={s.name}
                        >
                          <span className="block font-serif text-sm font-semibold text-ink truncate group-hover:text-accent transition-colors">
                            {s.name}
                          </span>
                        </button>
                      </div>

                      {/* 第 2 行：核心元数据行（版本/缓存 Badge 居左，打星 RatingStars 居右两极平衡） */}
                      <div className="flex items-center justify-between gap-2 mt-2 h-5">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          {isCached ? (
                            s.cached_version ? (
                              <Badge variant={s.latest_version && s.cached_version !== s.latest_version ? 'warning' : 'success'} className="text-[10px] px-1.5 py-px">
                                本地 v{s.cached_version}
                              </Badge>
                            ) : (
                              <Badge className="text-[10px] px-1.5 py-px">本地缓存</Badge>
                            )
                          ) : (
                            <Badge className="text-[10px] px-1.5 py-px">未缓存</Badge>
                          )}
                          {s.latest_version && (
                            <Badge className="text-[10px] px-1.5 py-px">远端 v{s.latest_version}</Badge>
                          )}
                        </div>

                        <div onClick={(e) => e.stopPropagation()} className="shrink-0 flex items-center gap-1.5">
                          {typeof s.star_count === 'number' && s.star_count > 0 && (
                            <span className="text-[10px] text-ink-faint font-sans tabular-nums" title={`全站共 ${s.star_count} 人评星`}>
                              {s.star_count}人
                            </span>
                          )}
                          <RatingStars
                            value={s.user_rating || 0}
                            onChange={isLoggedIn ? (r) => void handleUpdateRating(s.name, r, noteText, s.is_public) : undefined}
                            readonly={!isLoggedIn}
                            size="xs"
                          />
                        </div>
                      </div>

                      {/* 第 3 区：描述信息（固定两行基准槽位高度，保持严格等高对齐） */}
                      <p
                        className="mt-2 text-xs text-ink-light font-sans line-clamp-2 leading-relaxed cursor-pointer h-9 overflow-hidden"
                        onClick={() => void openDetail(s)}
                      >
                        {s.description || '（暂无详细功能描述）'}
                      </p>

                      {/* 第 4 区：微标签与私有备注轻量微聚合行 */}
                      <div className="mt-2 flex items-center justify-between gap-1.5 min-h-[1.5rem]" onClick={(e) => e.stopPropagation()}>
                        {/* 全局标准分类微标签 */}
                        <div className="flex items-center gap-1 min-w-0 flex-wrap">
                          {s.tags && s.tags.length > 0 ? (
                            <>
                              {s.tags.slice(0, 2).map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => setTagFilter(tagFilter === tag ? '' : tag)}
                                  className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
                                    tagFilter === tag
                                      ? 'bg-accent text-paper border-accent font-medium'
                                      : 'bg-paper-grid/20 border-dashed border-paper-grid text-ink-light hover:border-accent/40 hover:text-accent'
                                  }`}
                                  title={`按全局分类「${tag}」过滤`}
                                >
                                  #{tag}
                                </button>
                              ))}
                              {s.tags.length > 2 && (
                                <span
                                  className="text-[10px] text-ink-faint border border-dashed border-paper-grid px-1 rounded"
                                  title={s.tags.slice(2).map((t) => `#${t}`).join(', ')}
                                >
                                  +{s.tags.length - 2}
                                </span>
                              )}
                            </>
                          ) : null}
                        </div>

                        {/* 私有备注触发与展示（仅登录用户） */}
                        {isLoggedIn && (
                          <div className="shrink-0 max-w-[55%]">
                            {noteText ? (
                              <button
                                type="button"
                                onClick={() => setEditingNoteTarget(s)}
                                className="h-5 text-[10px] text-accent font-sans italic bg-accent-surface/50 px-2 rounded border border-accent/20 hover:border-accent/40 transition-colors flex items-center gap-1 max-w-full group/note truncate"
                                title={`备注：${noteText}${s.is_public ? '（已公开）' : ''}`}
                              >
                                <StickyNote size={10} className="shrink-0 opacity-70 group-hover/note:opacity-100" />
                                <span className="truncate">{noteText}</span>
                                {s.is_public && (
                                  <span className="text-[9px] px-1 py-px rounded bg-accent/20 text-accent font-medium shrink-0">
                                    公开
                                  </span>
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setEditingNoteTarget(s)}
                                className="h-5 text-[10px] text-ink-faint hover:text-accent font-sans px-1.5 rounded hover:bg-paper-grid/40 transition-colors flex items-center gap-1 opacity-60 hover:opacity-100"
                                title="添加私有备注"
                              >
                                <StickyNote size={11} />
                                <span>备注</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 第 5 区：底部信息与动作按钮（mt-auto 绝对沉底，单行零折叠） */}
                      <div className="flex items-center justify-between gap-2 pt-2.5 mt-auto border-t border-paper-grid/40">
                        <div className="min-w-0 flex-1">
                          {(isCached ? s.updated_at : s.remote_updated_at) ? (
                            <span className="text-[10px] text-ink-faint font-sans tabular-nums truncate block" title={isCached ? `本地更新: ${formatDate(s.updated_at)}` : `远端更新: ${formatDate(s.remote_updated_at)}`}>
                              {isCached ? formatDate(s.updated_at) : formatDate(s.remote_updated_at)}
                            </span>
                          ) : null}
                        </div>

                        {/* 快捷操作：打包下载 + 单项载入画板 */}
                        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => void handleDownloadZip(s.name)}
                            disabled={isDownloading}
                            aria-label={`打包下载「${s.name}」`}
                            className="relative h-8 w-8 flex items-center justify-center rounded-md hover:bg-paper-grid/80 text-ink-light hover:text-ink active:scale-[0.96] after:absolute after:-inset-1 after:content-[''] transition-[background-color,color,scale] duration-150 ease-out disabled:opacity-50"
                            title="打包下载 Skill (.zip)"
                          >
                            {isDownloading ? (
                              <Loader2 size={14} className="animate-spin text-accent" />
                            ) : (
                              <Download size={14} />
                            )}
                          </button>

                          {isLoggedIn && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => handleLoadSkillsToCanvas([s])}
                              className="text-xs px-2.5 py-1 h-7 flex items-center gap-1"
                              title="在画板中创建包含此 Skill 的检索节点"
                            >
                              <PlusCircle size={13} className="text-accent" />
                              载入画板
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            ) : (
              /* 高密度列表视图 */
              <div className="space-y-2">
                {filteredItems.map((s) => {
                  const isChecked = selectedNames.has(s.name);
                  const isDownloading = downloadingName === s.name;
                  const noteText = s.user_note || s.note;
                  const isCached = s.cached !== false;

                  return (
                    <div
                      key={s.name}
                      onClick={() => void openDetail(s)}
                      className={`p-3 rounded-xl border border-dashed border-paper-grid transition-[border-color,background-color] duration-150 ease-out flex items-center gap-3.5 cursor-pointer group ${
                        isChecked
                          ? 'border-accent bg-accent-surface/15 ring-1 ring-accent/30'
                          : 'bg-node-bg hover:border-accent/40 hover:shadow-xs'
                      }`}
                    >
                      {/* 复选框（仅登录用户） */}
                      {isLoggedIn && (
                        <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleSelect(s.name)}
                            aria-label={isChecked ? `取消选择 ${s.name}` : `选择 ${s.name}`}
                            aria-pressed={isChecked}
                            className="relative h-8 w-8 flex items-center justify-center rounded-md hover:bg-paper-grid/50 active:scale-[0.96] after:absolute after:-inset-1 after:content-[''] transition-[background-color,color,scale] duration-150 ease-out"
                            title={isChecked ? '取消选择' : '勾选此项'}
                          >
                            {isChecked ? (
                              <CheckSquare key="checked" size={17} className="icon-pop text-accent" />
                            ) : (
                              <Square key="unchecked" size={17} className="icon-pop text-ink-faint group-hover:text-ink-light" />
                            )}
                          </button>
                        </div>
                      )}

                      {/* 技能名称与状态徽标（纯粹双行：1行名称单行截断，2行状态徽标；时间移至右侧详情面板） */}
                      <div className="w-44 sm:w-52 shrink-0 min-w-0 flex flex-col justify-center gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openDetail(s);
                            }}
                            className="block min-w-0 max-w-full text-left font-serif text-sm font-semibold text-ink truncate group-hover:text-accent transition-colors"
                            title={s.name}
                          >
                            {s.name}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          {isCached ? (
                            s.cached_version ? (
                              <Badge variant={s.latest_version && s.cached_version !== s.latest_version ? 'warning' : 'success'} className="text-[10px] px-1.5 py-px">
                                本地 v{s.cached_version}
                              </Badge>
                            ) : (
                              <Badge className="text-[10px] px-1.5 py-px">本地缓存</Badge>
                            )
                          ) : (
                            <Badge className="text-[10px] px-1.5 py-px">未缓存</Badge>
                          )}
                          {s.latest_version && (
                            <Badge className="text-[10px] px-1.5 py-px">远端 v{s.latest_version}</Badge>
                          )}
                        </div>
                      </div>

                      {/* 功能描述与私有备注（中间弹性区域，支持超宽舒展） */}
                      <div className="flex-1 min-w-0 hidden md:block px-2">
                        <p className="text-xs text-ink-light font-sans truncate">
                          {s.description || '（暂无详细功能描述）'}
                        </p>
                        {isLoggedIn && noteText && (
                          <p
                            className="text-[11px] text-accent font-sans italic truncate mt-0.5 flex items-center gap-1"
                            title={`备注：${noteText}`}
                          >
                            <StickyNote size={11} className="shrink-0 opacity-70" />
                            <span className="truncate">{noteText}</span>
                          </p>
                        )}
                      </div>

                      {/* 用户标注列：上行打星评价与人数，下行全局微标签（聚合为同一列上下展示） */}
                      <div className="w-28 shrink-0 hidden sm:flex flex-col justify-center items-start gap-1" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          <RatingStars
                            value={s.user_rating || 0}
                            onChange={isLoggedIn ? (r) => void handleUpdateRating(s.name, r, noteText, s.is_public) : undefined}
                            readonly={!isLoggedIn}
                            size="xs"
                          />
                          {typeof s.star_count === 'number' && s.star_count > 0 && (
                            <span className="text-[10px] text-ink-faint font-sans tabular-nums" title={`全站共 ${s.star_count} 人评星`}>
                              {s.star_count}人
                            </span>
                          )}
                        </div>
                        {s.tags && s.tags.length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            {s.tags.slice(0, 2).map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => setTagFilter(tagFilter === tag ? '' : tag)}
                                className={`text-[10px] px-1.5 py-px rounded border transition-colors ${
                                  tagFilter === tag
                                    ? 'bg-accent text-paper border-accent font-medium'
                                    : 'bg-paper-grid/20 border-dashed border-paper-grid text-ink-light hover:border-accent/40 hover:text-accent'
                                }`}
                                title={`按全局分类「${tag}」过滤`}
                              >
                                #{tag}
                              </button>
                            ))}
                            {s.tags.length > 2 && (
                              <span
                                className="text-[10px] text-ink-faint border border-dashed border-paper-grid px-1 rounded"
                                title={s.tags.slice(2).map((t) => `#${t}`).join(', ')}
                              >
                                +{s.tags.length - 2}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 快捷操作：打包下载 + 单项载入画板 */}
                      <div className="flex items-center gap-1.5 shrink-0 ms-auto md:ms-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => void handleDownloadZip(s.name)}
                          disabled={isDownloading}
                          aria-label={`打包下载「${s.name}」`}
                          className="relative h-8 w-8 flex items-center justify-center rounded-md hover:bg-paper-grid/80 text-ink-light hover:text-ink active:scale-[0.96] after:absolute after:-inset-1 after:content-[''] transition-[background-color,color,scale] duration-150 ease-out disabled:opacity-50"
                          title="打包下载 Skill (.zip)"
                        >
                          {isDownloading ? (
                            <Loader2 size={14} className="animate-spin text-accent" />
                          ) : (
                            <Download size={14} />
                          )}
                        </button>

                        {isLoggedIn && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleLoadSkillsToCanvas([s])}
                            className="text-xs px-2.5 py-1 h-7 flex items-center gap-1"
                            title="在画板中创建包含此 Skill 的检索节点"
                          >
                            <PlusCircle size={13} className="text-accent" />
                            <span className="hidden sm:inline">载入画板</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 流式触底哨兵与加载更多状态 */}
            <div ref={sentinelRef} className="py-6 flex justify-center items-center">
              {loadingMore && (
                <div className="flex items-center gap-2 text-xs font-sans text-ink-light">
                  <Loader2 size={16} className="animate-spin text-accent" />
                  <span>加载更多技能...</span>
                </div>
              )}
              {!hasMore && filteredItems.length > 0 && (
                <span className="text-xs text-ink-faint font-sans select-none">已加载全部 {total} 个技能</span>
              )}
            </div>
          </div>
        )}

        {/* 详情侧边栏抽屉 */}
        <Drawer
          isOpen={!!detail}
          onClose={closeDetail}
          title="Skill 详情"
          hasPrev={hasPrev}
          hasNext={hasNext}
          onPrev={handlePrev}
          onNext={handleNext}
          prevTitle="上一个 Skill (←)"
          nextTitle="下一个 Skill (→)"
          width="w-[560px] xl:w-[640px] max-w-[92vw]"
          footer={
            detail ? (
              <>
                <Button variant="ghost" onClick={closeDetail}>
                  关闭
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void handleDownloadZip(detail.name)}
                  disabled={downloadingName === detail.name}
                  className="flex items-center gap-1.5"
                >
                  {downloadingName === detail.name ? (
                    <Loader2 size={14} className="animate-spin text-accent" />
                  ) : (
                    <Download size={14} />
                  )}
                  打包下载 (.zip)
                </Button>
                {isLoggedIn && (
                  <Button
                    variant="primary"
                    onClick={() => {
                      handleLoadSkillsToCanvas([detail]);
                      closeDetail();
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <PlusCircle size={14} />
                    载入画板
                  </Button>
                )}
              </>
            ) : null
          }
        >
          {detail && (
            <div className="space-y-4">
              {/* 头部摘要信息 */}
              <div className="flex items-start justify-between gap-3 flex-wrap border-b border-paper-grid pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-serif text-lg font-bold text-ink">{detail.name}</span>
                    {detail.cached !== false
                      ? (detail.cached_version
                        ? <Badge variant={detail.latest_version && detail.cached_version !== detail.latest_version ? 'warning' : 'success'}>
                            本地 v{detail.cached_version}
                          </Badge>
                        : <Badge>本地缓存</Badge>)
                      : <Badge>未缓存</Badge>}
                    {detail.latest_version && <Badge>远端 v{detail.latest_version}</Badge>}
                    {detail.license && <span className="text-xs text-ink-faint font-mono">({detail.license})</span>}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-ink-light font-sans tabular-nums mt-1">
                    {detail.cached !== false && detail.updated_at && (
                      <span>本地更新: {formatDate(detail.updated_at)}</span>
                    )}
                    {detail.remote_updated_at && (
                      <span>远端更新: {formatDate(detail.remote_updated_at)}</span>
                    )}
                  </div>
                  <p className="text-xs text-ink-light font-sans">{detail.description || '（无描述）'}</p>
                </div>

                {typeof detail.star_count === 'number' && detail.star_count > 0 && (
                  <span className="text-xs text-ink-light font-sans flex items-center gap-1 self-start sm:self-auto">
                    共 <span className="font-mono text-ink font-semibold">{detail.star_count}</span> 人评星
                  </span>
                )}
              </div>

              {/* 完整详情（正文/文件树）加载反馈与就地重试 */}
              {detailLoading && (
                <div role="status" className="flex items-center gap-2 text-xs text-ink-light font-sans">
                  <Loader2 size={14} className="animate-spin text-accent" />
                  正在加载完整文档与文件树…
                </div>
              )}
              {detailError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-error/30 bg-error/5 text-xs text-error font-sans"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <CircleAlert size={14} className="shrink-0" />
                    <span className="truncate">{detailError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void openDetail(detail)}
                    className="shrink-0 underline underline-offset-2 hover:no-underline transition-colors"
                  >
                    重试
                  </button>
                </div>
              )}

              {/* 独立模块化：全局标准分类 + 个人私有评星备忘 + 团队公开经验交流面板 */}
              <SkillAnnotationPanel
                skill={detail}
                candidateTags={availableTags}
                onAnnotationChange={handleDetailAnnotationChange}
                onTagsChange={handleDetailTagsChange}
                onPublicNotesChange={handleDetailPublicNotesChange}
              />

              {/* 详情选项卡：示例图 vs 文档预览 vs 文件列表（访问后保持挂载，切换零重解析） */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 border-b border-paper-grid" role="tablist" aria-label="Skill 详情视图">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={detailTab === 'preview'}
                    onClick={() => selectDetailTab('preview')}
                    className={`pb-2 px-1 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
                      detailTab === 'preview'
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink-light hover:text-ink'
                    }`}
                  >
                    <ImageIcon size={14} /> 示例图
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={detailTab === 'doc'}
                    onClick={() => selectDetailTab('doc')}
                    className={`pb-2 px-1 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
                      detailTab === 'doc'
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink-light hover:text-ink'
                    }`}
                  >
                    <FileText size={14} /> SKILL.md
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={detailTab === 'files'}
                    onClick={() => selectDetailTab('files')}
                    className={`pb-2 px-1 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
                      detailTab === 'files'
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink-light hover:text-ink'
                    }`}
                  >
                    <FolderTree size={14} /> 文件列表 ({detail.files?.length ?? detail.file_count ?? 0})
                  </button>
                </div>

                {/* 示例图展示区（只读查看 + 点击全屏放大） */}
                {visitedTabs.has('preview') && (
                  <div role="tabpanel" hidden={detailTab !== 'preview'}>
                    <SkillPreviewPanel
                      skillName={detail.name}
                      previewImage={detail.preview_image}
                      readOnly
                    />
                  </div>
                )}

                {/* SKILL.md 文档区（内置双速渐进高亮，毫秒级即刻挂载，无需多余延迟） */}
                {visitedTabs.has('doc') && (
                  <div role="tabpanel" hidden={detailTab !== 'doc'}>
                    <MarkdownViewer
                      content={detail.body}
                      emptyText="（暂无 SKILL.md 文档）"
                      copyable
                      className="max-h-[460px]"
                    />
                  </div>
                )}

                {/* 文件树列表区（树形结构 + 默认文件夹折叠 + 即时搜索） */}
                {visitedTabs.has('files') && (
                  <div role="tabpanel" hidden={detailTab !== 'files'}>
                    <SkillFileTree files={detail.files} maxHeightClass="max-h-[460px]" />
                  </div>
                )}
              </div>
            </div>
          )}
        </Drawer>

        {/* 独立备注编辑模态框 */}
        {editingNoteTarget && (
          <NoteEditModal
            open={!!editingNoteTarget}
            onClose={() => setEditingNoteTarget(null)}
            title="评星、备忘与公开共享"
            resourceName={editingNoteTarget.name}
            initialRating={editingNoteTarget.user_rating ?? 0}
            initialNote={editingNoteTarget.user_note ?? editingNoteTarget.note ?? ''}
            initialTags={editingNoteTarget.tags ?? editingNoteTarget.user_tags ?? []}
            suggestedTags={availableTags}
            showPublicToggle={true}
            initialIsPublic={editingNoteTarget.is_public ?? false}
            publicNotes={editingNoteTarget.public_notes ?? []}
            onSave={onSaveNoteModal}
          />
        )}
      </main>
    </div>
  );
};

export default BifrostSkillsPage;
