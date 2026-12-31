import React, { useEffect, useRef, useState } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
  className?: string;
  ariaLabel?: string;

  /** 切篇导航：是否存在上一条 */
  hasPrev?: boolean;
  /** 切篇导航：是否存在下一条 */
  hasNext?: boolean;
  /** 上一切篇回调 */
  onPrev?: () => void;
  /** 下一切篇回调 */
  onNext?: () => void;
  /** 上一切篇按钮提示，默认「上一条 (←)」 */
  prevTitle?: string;
  /** 下一切篇按钮提示，默认「下一条 (→)」 */
  nextTitle?: string;
}

const CLOSE_FALLBACK_MS = 260;

/**
 * 全局右侧抽屉容器：
 * - 纯 CSS 合成器过渡（transform / opacity），可中断：关闭途中再次打开会从当前进度平滑折返；
 * - 退场由 transitionend 驱动并带超时兜底，不再用固定定时器猜测动画时长；
 * - 共享 useBodyScrollLock 滚动条差额补偿，防止 Windows 下页面 17px 剧烈重排颠簸；
 * - 内置切篇导航与键盘 ArrowLeft/ArrowRight 全局监听（自动避开表单输入），业务页面零冗余代码；
 * - 打开时接管焦点、Tab 焦点闭环、关闭后归还焦点到触发元素；
 * - 严禁引入 backdrop-blur 滤镜，以保障最高 GPU 渲染效率。
 */
export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  headerRight,
  children,
  footer,
  width = 'w-[520px] max-w-[92vw]',
  className = '',
  ariaLabel = '详情面板',
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  prevTitle = '上一条 (←)',
  nextTitle = '下一条 (→)',
}) => {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  // 父组件通常在关闭瞬间就把 children/footer 置空：缓存最后一次有效内容，
  // 保证退场滑动期间面板内容保持完整，不会先闪成空白再滑出。
  const contentCacheRef = useRef<{ children?: React.ReactNode; footer?: React.ReactNode }>({});
  if (children != null && children !== false) contentCacheRef.current.children = children;
  if (footer != null && footer !== false) contentCacheRef.current.footer = footer;
  const renderedChildren = children ?? contentCacheRef.current.children;
  const renderedFooter = footer ?? contentCacheRef.current.footer;

  // 入场/退场生命周期：退场由 transitionend 结束，超时仅作兜底
  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setClosing(false);
      return;
    }
    if (!shouldRender) return;
    // 减少动效模式：不播放滑动退场，直接卸载，避免无过渡时等待兜底定时器
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShouldRender(false);
      setClosing(false);
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setShouldRender(false);
      setClosing(false);
    }, CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen, shouldRender]);

  const finishClose = () => {
    setShouldRender(false);
    setClosing(false);
  };

  // 打开时记录触发元素；关闭（含卸载）后归还焦点
  useEffect(() => {
    if (!isOpen) return;
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    return () => {
      const target = restoreFocusRef.current;
      if (target && typeof target.focus === 'function' && document.contains(target)) {
        target.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  // 等面板真正挂载后再接管焦点（入场首帧 shouldRender 仍为 false，单靠 isOpen 的 rAF 可能早于挂载）
  useEffect(() => {
    if (!isOpen || !shouldRender) return;
    const raf = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) {
        panel.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, shouldRender]);

  // Esc 关闭 + Tab 焦点闭环
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // 内置切篇导航：监听键盘左右键切篇（自动排除输入框聚焦状态）
  useEffect(() => {
    if (!isOpen || (!onPrev && !onNext)) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;

      if (e.key === 'ArrowLeft' && onPrev && hasPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && onNext && hasNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onPrev, onNext, hasPrev, hasNext]);

  // 背景滚动锁定（带滚动条宽度补偿，防 Windows 页面 17px 重排颠簸）
  useBodyScrollLock(isOpen);

  if (!shouldRender) return null;

  const showNav = onPrev != null || onNext != null;

  const handlePanelTransitionEnd = (e: React.TransitionEvent<HTMLElement>) => {
    if (!closing || e.target !== e.currentTarget || e.propertyName !== 'transform') return;
    finishClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === 'string' ? title : ariaLabel}
      className="fixed inset-0 z-50 pointer-events-none"
    >
      {/* 遮罩层：纯 CSS 合成器透明度过渡 */}
      <div
        className="drawer-backdrop absolute inset-0 pointer-events-auto bg-ink/30"
        data-closing={closing || undefined}
        onClick={onClose}
      />

      {/* 抽屉容器：纯 CSS 合成器 translate3d 平移，可从中断处折返 */}
      <aside
        ref={panelRef}
        tabIndex={-1}
        inert={closing || undefined}
        aria-hidden={closing || undefined}
        onTransitionEnd={handlePanelTransitionEnd}
        data-closing={closing || undefined}
        className={`drawer-panel absolute right-0 top-0 h-full ${width} bg-paper border-l border-paper-grid shadow-[-8px_0_28px_rgba(43,41,38,0.08)] flex flex-col pointer-events-auto focus:outline-none ${className}`}
      >
        {/* 头部标题栏 */}
        <div className="flex items-center justify-between px-5 h-[56px] shrink-0 border-b border-paper-grid/60 bg-paper">
          <div className="flex items-center gap-2 min-w-0">
            {typeof title === 'string' ? (
              <h2 className="font-serif text-lg font-bold text-ink truncate">{title}</h2>
            ) : (
              title
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* 内置切篇导航控件 */}
            {showNav && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!hasPrev}
                  aria-label={prevTitle}
                  title={prevTitle}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-light hover:text-ink hover:bg-paper-grid/30 active:scale-[0.96] transition-[scale,color,background-color] duration-150 ease-out disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <ChevronLeft size={18} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!hasNext}
                  aria-label={nextTitle}
                  title={nextTitle}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-light hover:text-ink hover:bg-paper-grid/30 active:scale-[0.96] transition-[scale,color,background-color] duration-150 ease-out disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <ChevronRight size={18} strokeWidth={1.75} />
                </button>
                <div className="h-4 w-px bg-paper-grid/50 mx-1" />
              </div>
            )}

            {headerRight}

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭面板 (Esc)"
              title="关闭 (Esc)"
              className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-light hover:text-ink hover:bg-paper-grid/30 active:scale-[0.96] transition-[scale,color,background-color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X size={18} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* 内容区：列向 flex 滚动容器，子元素一律 shrink-0，
            避免折叠块展开后内容超高时默认的 flex-shrink 压缩已有元素（如图片预览被压小、文字重叠），
            保证「展开只追加内容并滚动」，不改变已有元素布局 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5 relative focus-visible:outline-none custom-scrollbar [&>*]:shrink-0">
          {renderedChildren}
        </div>

        {/* 底部操作栏（可选） */}
        {renderedFooter && (
          <div className="flex items-center justify-end gap-2 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shrink-0 border-t border-paper-grid/60 bg-paper">
            {renderedFooter}
          </div>
        )}
      </aside>
    </div>
  );
};

export default Drawer;
