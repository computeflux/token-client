import { Card, CardContent } from "@/components/ui/card";
import { useNavigation } from "@/contexts/NavigationContext";
import { MessageSquare, Zap, Box, Cpu } from "lucide-react";

const quickLinks = [
  {
    id: "models" as const,
    label: "Models",
    desc: "AI Models · Pricing · Context",
    icon: Cpu,
  },
  {
    id: "claude" as const,
    label: "Claude",
    desc: "Anthropic API Keys · Quota · Forwarding",
    icon: MessageSquare,
  },
  {
    id: "chatgpt" as const,
    label: "ChatGPT",
    desc: "OpenAI API Keys · Quota · Forwarding",
    icon: Zap,
  },
  {
    id: "ollama" as const,
    label: "Ollama",
    desc: "Docker · Model Proxy · Stats",
    icon: Box,
  },
];

export default function WelcomePage() {
  const { setCurrentPage } = useNavigation();

  return (
    <div className="flex flex-col items-center py-8 px-6">
      <div className="text-center mb-6">
        <h1 className="text-base font-bold text-foreground mb-1">
          Token Client
        </h1>
        <p className="text-xs text-muted-foreground">
          Local AI API Forwarding & Traffic Management
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl w-full">
        {quickLinks.map((link) => (
          <Card
            key={link.id}
            className="cursor-pointer hover:bg-accent transition-colors"
            onClick={() => setCurrentPage(link.id)}
          >
            <CardContent className="p-4 flex flex-col items-center text-center gap-2">
              <link.icon size={20} className="text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                {link.label}
              </h3>
              <p className="text-xs text-muted-foreground leading-tight">
                {link.desc}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
