import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bifrostService } from '../../shared/services/bifrost';
import { annotationService } from '../../shared/services/admin';
import { useFeedback } from '../../shared/components/ui/FeedbackProvider';
import type { CachedBifrostSkill } from '../../shared/types';
import { formatLoadError } from './formatLoadError';

const DEFAULT_PAGE_SIZE = 24;

export interface BifrostSkillsInitialState {
  q?: string;
  ratingFilter?: string;
  tagFilter?: string;
}

export interface UseBifrostSkillsOptions {
  pageSize?: number;
  fetcher?: (params: { q?: string; force?: boolean; skip?: number; limit?: number }) => Promise<{
    skills: CachedBifrostSkill[];
    total: number;
    remote_available?: boolean;
    available_tags?: string[];
  }>;
  /** 初始筛选状态（用于从 URL 深链恢复，首屏直接按该条件拉取，避免二次闪烁） */
  initial?: BifrostSkillsInitialState;
}

export function useBifrostSkills(options: UseBifrostSkillsOptions = {}) {
  const { pageSize = DEFAULT_PAGE_SIZE, fetcher, initial } = options;
  const { showToast } = useFeedback();

  const [items, setItems] = useState<CachedBifrostSkill[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [remoteAvailable, setRemoteAvailable] = useState(true);
  const [backendTags, setBackendTags] = useState<string[]>([]);

  const [q, setQ] = useState(initial?.q ?? '');
  const [debouncedQ, setDebouncedQ] = useState((initial?.q ?? '').trim());
  const [ratingFilter, setRatingFilter] = useState(initial?.ratingFilter ?? '');
  const [tagFilter, setTagFilter] = useState(initial?.tagFilter ?? '');

  const sentinelRef = useRef<HTMLDivElement>(null);
  const nextSkipRef = useRef(0);
  const isFirstLoad = useRef(true);
  const requestSeq = useRef(0);

  // 搜索词防抖
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(q.trim());
    }, 350);
    return () => window.clearTimeout(t);
  }, [q]);

  // 获取某一页数据
  const fetchPage = useCallback(
    async (skip: number, limit: number, keyword: string, force = false) => {
      const fn = fetcher || bifrostService.listSkills;
      return fn({
        q: keyword || undefined,
        skip,
        limit,
        force,
      });
    },
    [fetcher]
  );

  // 首屏或重置加载
  const load = useCallback(
    async (force = false) => {
      const seq = ++requestSeq.current;
      if (isFirstLoad.current) {
        setLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setError('');
      try {
        const res = await fetchPage(0, pageSize, debouncedQ, force);
        if (seq !== requestSeq.current) return;
        setItems(res.skills ?? []);
        setTotal(res.total ?? 0);
        setRemoteAvailable(res.remote_available !== false);
        if (Array.isArray(res.available_tags)) {
          setBackendTags(res.available_tags);
        }
        nextSkipRef.current = (res.skills ?? []).length;
      } catch (e: any) {
        if (seq !== requestSeq.current) return;
        setError(formatLoadError(e, '加载 Skills 失败，请重试'));
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setIsRefreshing(false);
          isFirstLoad.current = false;
        }
      }
    },
    [debouncedQ, fetchPage, pageSize]
  );

  // 搜索词变化时回到第一页并重新加载
  useEffect(() => {
    nextSkipRef.current = 0;
    void load(false);
  }, [debouncedQ, load]);

  // 加载更多（流式触底加载）
  const loadMore = useCallback(async () => {
    if (loading || loadingMore || isRefreshing || items.length >= total) return;
    const seq = requestSeq.current;
    const skip = nextSkipRef.current;
    setLoadingMore(true);
    try {
      const res = await fetchPage(skip, pageSize, debouncedQ, false);
      // 筛选条件/刷新已切换：丢弃过期分页结果，避免旧关键词数据混入新列表
      if (seq !== requestSeq.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((s) => s.name));
        const append = (res.skills ?? []).filter((s) => !seen.has(s.name));
        return [...prev, ...append];
      });
      setTotal(res.total ?? 0);
      if (Array.isArray(res.available_tags) && res.available_tags.length > 0) {
        setBackendTags((prev) => Array.from(new Set([...prev, ...res.available_tags!])).sort((a, b) => a.localeCompare(b)));
      }
      nextSkipRef.current = skip + (res.skills ?? []).length;
    } catch (e: any) {
      if (seq !== requestSeq.current) return;
      showToast(e?.message || '加载更多失败，请重试', { type: 'error' });
    } finally {
      setLoadingMore(false);
    }
  }, [debouncedQ, fetchPage, items.length, loading, loadingMore, isRefreshing, pageSize, showToast, total]);

  // IntersectionObserver 监听底部哨兵
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || loading || items.length >= total) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore, loading, items.length, total]);

  // 聚合全局标准标签池（后端全量下发优先，合并已加载条目中的 tags 兜底）
  const availableTags = useMemo(() => {
    const set = new Set<string>(backendTags);
    for (const item of items) {
      if (Array.isArray(item.tags)) {
        for (const t of item.tags) {
          if (t && t.trim()) set.add(t.trim());
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [backendTags, items]);

  // 快捷更新星级评分（乐观更新 + 失败回滚）
  const updateRating = async (
    skillName: string,
    nextRating: number,
    currentNote?: string,
    isPublic?: boolean
  ): Promise<boolean> => {
    const target = items.find((s) => s.name === skillName);
    const prevRating = target?.user_rating ?? 0;
    const prevNote = target?.user_note ?? target?.note ?? '';
    const prevPublic = target?.is_public ?? false;

    // 1. 立即乐观更新
    setItems((prev) =>
      prev.map((s) =>
        s.name === skillName ? { ...s, user_rating: nextRating } : s
      )
    );

    try {
      const res = await annotationService.setAnnotation({
        resource_type: 'bifrost_skill',
        resource_id: skillName,
        rating: nextRating,
        note: currentNote !== undefined ? currentNote : prevNote,
        is_public: isPublic !== undefined ? isPublic : prevPublic,
      });
      setItems((prev) =>
        prev.map((s) =>
          s.name === skillName
            ? {
                ...s,
                user_rating: res.rating,
                user_note: res.note,
                note: res.note,
                is_public: res.is_public,
              }
            : s
        )
      );
      showToast(nextRating > 0 ? `已评为 ${nextRating} 星` : '已清除评分', { type: 'success' });
      return true;
    } catch (e: any) {
      // 回滚
      setItems((prev) =>
        prev.map((s) =>
          s.name === skillName ? { ...s, user_rating: prevRating } : s
        )
      );
      showToast(e?.message || '评分更新失败', { type: 'error' });
      return false;
    }
  };

  // 快捷保存私有备注与公开状态（乐观更新 + 失败回滚）
  const saveNote = async (
    skillName: string,
    nextRating: number,
    nextNote: string,
    isPublic: boolean = false
  ): Promise<boolean> => {
    const target = items.find((s) => s.name === skillName);
    const prevRating = target?.user_rating ?? 0;
    const prevNote = target?.user_note ?? target?.note ?? '';
    const prevPublic = target?.is_public ?? false;

    setItems((prev) =>
      prev.map((s) =>
        s.name === skillName
          ? {
              ...s,
              user_rating: nextRating,
              user_note: nextNote.trim(),
              note: nextNote.trim(),
              is_public: isPublic,
            }
          : s
      )
    );

    try {
      const res = await annotationService.setAnnotation({
        resource_type: 'bifrost_skill',
        resource_id: skillName,
        rating: nextRating,
        note: nextNote.trim(),
        is_public: isPublic,
      });
      setItems((prev) =>
        prev.map((s) =>
          s.name === skillName
            ? {
                ...s,
                user_rating: res.rating,
                user_note: res.note,
                note: res.note,
                is_public: res.is_public,
              }
            : s
        )
      );
      showToast('标注与心得已保存', { type: 'success' });
      return true;
    } catch (e: any) {
      setItems((prev) =>
        prev.map((s) =>
          s.name === skillName
            ? {
                ...s,
                user_rating: prevRating,
                user_note: prevNote,
                note: prevNote,
                is_public: prevPublic,
              }
            : s
        )
      );
      showToast(e?.message || '保存标注失败', { type: 'error' });
      return false;
    }
  };

  // 客户端过滤（基于星级/备注/全局统一标签）
  const filteredItems = useMemo(() => {
    return items.filter((s) => {
      if (ratingFilter === '5' && (s.user_rating ?? 0) !== 5) return false;
      if (ratingFilter === '4+' && (s.user_rating ?? 0) < 4) return false;
      if (ratingFilter === '3+' && (s.user_rating ?? 0) < 3) return false;
      if (ratingFilter === 'rated' && !(s.user_rating && s.user_rating > 0)) return false;
      if (ratingFilter === 'unrated' && (s.user_rating && s.user_rating > 0)) return false;
      if (ratingFilter === 'noted' && !s.user_note?.trim() && !s.note?.trim()) return false;
      // 全局业务分类过滤
      if (tagFilter && (!s.tags || !s.tags.includes(tagFilter))) return false;
      return true;
    });
  }, [items, ratingFilter, tagFilter]);

  return {
    items,
    setItems,
    filteredItems,
    total,
    loading,
    isRefreshing,
    loadingMore,
    hasMore: items.length < total,
    error,
    remoteAvailable,
    q,
    setQ,
    ratingFilter,
    setRatingFilter,
    tagFilter,
    setTagFilter,
    availableTags,
    sentinelRef,
    load,
    loadMore,
    updateRating,
    saveNote,
  };
}
