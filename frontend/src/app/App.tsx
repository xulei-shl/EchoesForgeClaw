import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '../shared/stores/authStore';
import { FeedbackProvider } from '../shared/components/ui/FeedbackProvider';
import HomePage from './routes/HomePage';
import LoginPage from './routes/LoginPage';
import AdminLayout from '../admin/AdminLayout';
import UsersPage from '../admin/pages/UsersPage';
import LlmConfigsPage from '../admin/pages/LlmConfigsPage';
import PromptsPage from '../admin/pages/PromptsPage';
import BifrostPromptsPage from '../admin/pages/BifrostPromptsPage';
import BifrostSkillsPage from '../admin/pages/BifrostSkillsPage';
import NodeConfigsPage from '../admin/pages/NodeConfigsPage';
import FastClawAgentsPage from '../admin/pages/FastClawAgentsPage';
import SkillAgentConfigsPage from '../admin/pages/SkillAgentConfigsPage';
import SettingsPage from '../admin/pages/SettingsPage';

// 重型路由与库页面按需加载：避免画布/画廊/吉祥物代码阻塞提示词与技能页首屏
const CanvasPage = lazy(() => import('./routes/CanvasPage'));
const GalleryPage = lazy(() => import('./routes/GalleryPage'));
const UserBifrostPromptsPage = lazy(() => import('../library/bifrost/BifrostPromptsPage'));
const UserBifrostSkillsPage = lazy(() => import('../library/bifrost/BifrostSkillsPage'));
const MascotWidget = lazy(() =>
  import('../canvas/components/mascot').then((m) => ({ default: m.MascotWidget }))
);

/** 路由级 Suspense 兜底：超过 280ms 仍未就绪才显示文案，避免极短等待闪烁 */
const RouteFallback: React.FC = () => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShow(true), 280);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="min-h-screen bg-paper flex items-center justify-center" aria-busy="true">
      {show && (
        <span role="status" className="text-sm text-ink-faint font-sans">
          加载中…
        </span>
      )}
    </div>
  );
};

// 路由守卫：未登录时跳转登录页，登录后回到原页面
const PrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <div className="min-h-screen bg-paper flex items-center justify-center">加载中...</div>;
  }

  return user ? <>{children}</> : <Navigate to="/login" replace state={{ from: location }} />;
};

// 管理员路由守卫：非管理员（或未登录）不可进入管理后台
const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <div className="min-h-screen bg-paper flex items-center justify-center">加载中...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/bookplate"
        element={
          <PrivateRoute>
            <CanvasPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/history"
        element={
          <PrivateRoute>
            <GalleryPage mode="history" />
          </PrivateRoute>
        }
      />
      <Route
        path="/favorites"
        element={
          <PrivateRoute>
            <GalleryPage mode="favorites" />
          </PrivateRoute>
        }
      />
      <Route
        path="/gallery"
        element={
          <PrivateRoute>
            <GalleryPage mode="gallery" />
          </PrivateRoute>
        }
      />
      <Route
        path="/prompts"
        element={<UserBifrostPromptsPage />}
      />
      <Route
        path="/skills"
        element={<UserBifrostSkillsPage />}
      />
      {/* 管理后台（仅管理员） */}
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminLayout />
          </AdminRoute>
        }
      >
        <Route index element={<Navigate to="/admin/users" replace />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="llm-configs" element={<LlmConfigsPage />} />
        <Route path="prompt-templates" element={<PromptsPage />} />
        <Route path="prompts" element={<BifrostPromptsPage />} />
        <Route path="skills" element={<BifrostSkillsPage />} />
        <Route path="node-configs" element={<NodeConfigsPage />} />
        <Route path="fastclaw-agents" element={<FastClawAgentsPage />} />
        <Route path="skill-agent-configs" element={<SkillAgentConfigsPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

// 仅登录用户可见的吉祥物动态小组件（全页面互动、自由拖拽、换装与反馈）
const AuthenticatedMascotWidget: React.FC = () => {
  const { user } = useAuth();
  if (!user) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <MascotWidget />
    </Suspense>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <FeedbackProvider>
        <Router>
          <Suspense fallback={<RouteFallback />}>
            <AppRoutes />
          </Suspense>
          {/* 仅登录用户可见的吉祥物小组件 */}
          <AuthenticatedMascotWidget />
        </Router>
      </FeedbackProvider>
    </AuthProvider>
  );
};

export default App;
