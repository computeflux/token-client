import { useNavigation } from "@/contexts/NavigationContext";
import Dashboard from "@/pages/Dashboard";
import ModelDetail from "@/pages/ModelDetail";
import type React from "react";

const PageRouter: React.FC = () => {
  const { currentPage } = useNavigation();

  switch (currentPage) {
    case "model-detail":
      return <ModelDetail />;
    case "dashboard":
    case "models":
    default:
      return <Dashboard />;
  }
};

export default PageRouter;
