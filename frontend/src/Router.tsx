import { createBrowserRouter } from "react-router-dom";
import Shop from "./pages/Shop";
import EngagementTasksPage from "./pages/EngagementTasksPage.tsx";
import AdminDashboard from "./pages/AdminDashboard";
import OrdersPage from "./pages/Orders";
import SecurityPage from "./pages/SecurityPage";

export const router = createBrowserRouter([
  { path: "/", element: <Shop /> },
  { path: "/engagement-tasks", element: <EngagementTasksPage /> },
  { path: "/orders", element: <OrdersPage /> },
  { path: "/security", element: <SecurityPage /> },
  { path: "/admin", element: <AdminDashboard /> },
], { basename: import.meta.env.BASE_URL });

export default router;
