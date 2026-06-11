import { useNavigation } from "@/contexts/NavigationContext";
import ApiKeysPage from "@/pages/ApiKeys";
import ModelsSection from "@/pages/ModelsSection";
import OllamaPage from "@/pages/Ollama";
import type React from "react";

const PageRouter: React.FC = () => {
  const { currentPage } = useNavigation();

  switch (currentPage) {
    case "claude":
      return <ApiKeysPage provider="anthropic" title="Claude" />;
    case "chatgpt":
      return <ApiKeysPage provider="openai" title="ChatGPT" />;
    case "ollama":
      return <OllamaPage />;
    case "models":
    default:
      return <ModelsSection />;
  }
};

export default PageRouter;
