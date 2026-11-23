import { RepoBrowseIndexPage } from "./pages/RepoBrowseIndexPage";
import { RepoBrowsePage } from "./pages/RepoBrowsePage";
import { RepoConnectionsPage } from "./pages/RepoConnectionsPage";

export const repoRoutes = [
  { path: "/repo-connections", element: <RepoConnectionsPage /> },
  { path: "/repos", element: <RepoBrowseIndexPage /> },
  {
    path: "/projects/:projectId/repos/:bindingId",
    element: <RepoBrowsePage />,
  },
];
