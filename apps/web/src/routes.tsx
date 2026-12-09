import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { GuestOnly, RequireAuth } from '@/features/auth/route-guards';
import { AcceptLinkPage } from '@/features/sharing/AcceptLinkPage';
import { DocumentPage } from '@/features/documents/DocumentPage';
import { DocumentsPage } from '@/features/documents/DocumentsPage';
import { ProfilePage } from '@/features/profile/ProfilePage';
import { NotFoundPage } from '@/pages/NotFoundPage';

export const router = createBrowserRouter([
  {
    element: <GuestOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <DocumentsPage /> },
          { path: '/documents/:documentId', element: <DocumentPage /> },
          { path: '/share/:token', element: <AcceptLinkPage /> },
          { path: '/profile', element: <ProfilePage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]);
