import { useNavigation } from "@/contexts/NavigationContext";
import ComputeSharing from "@/pages/ComputeSharing";
import Dashboard from "@/pages/Dashboard";
import ErrorLog from "@/pages/ErrorLog";
import ModelDetail from "@/pages/ModelDetail";
import Models from "@/pages/Models";
import SmartRouting from "@/pages/SmartRouting";
import type React from "react";

const PageRouter: React.FC = () => {
  const { currentPage } = useNavigation();

  switch (currentPage) {
    case "dashboard":
      return <Dashboard />;
    case "model-detail":
      return <ModelDetail />;
    case "error-log":
      return <ErrorLog />;
    case "models":
      return <Models />;
    case "smart-routing":
      return <SmartRouting />;
    case "compute-sharing":
      return <ComputeSharing />;
    default:
      return <ComputeSharing />;
  }
};

export default PageRouter;
