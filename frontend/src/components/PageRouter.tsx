import { useNavigation } from "@/contexts/NavigationContext";
import ModelsSection from "@/pages/ModelsSection";
import type React from "react";

const PageRouter: React.FC = () => {
  const { currentPage } = useNavigation();

  switch (currentPage) {
    case "models":
    default:
      return <ModelsSection />;
  }
};

export default PageRouter;
