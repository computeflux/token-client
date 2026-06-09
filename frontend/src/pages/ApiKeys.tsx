import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Pause, Play } from "lucide-react";

interface ApiKey {
  id: number;
  label: string;
  maskedKey: string;
  quotaUsed: number;
  quotaLimit: number;
  isPaused: boolean;
}

interface Props {
  provider: string;
  title: string;
}

export default function ApiKeysPage({ provider, title }: Props) {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [quota, setQuota] = useState("");

  const addKey = () => {
    if (!label || !apiKey) return;
    const newKey: ApiKey = {
      id: Date.now(),
      label,
      maskedKey: apiKey.slice(0, 8) + "****" + apiKey.slice(-4),
      quotaUsed: 0,
      quotaLimit: parseInt(quota) || 0,
      isPaused: false,
    };
    setKeys([...keys, newKey]);
    setLabel("");
    setApiKey("");
    setQuota("");
  };

  const togglePause = (id: number) => {
    setKeys(
      keys.map((k) => (k.id === id ? { ...k, isPaused: !k.isPaused } : k)),
    );
  };

  const deleteKey = (id: number) => {
    setKeys(keys.filter((k) => k.id !== id));
  };

  return (
    <div className="p-6">
      <h2 className="text-sm font-bold text-foreground mb-4">
        {title} API Keys
      </h2>

      {/* Add form */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label className="text-xs text-muted-foreground mb-1 block">
                Label
              </label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="my-key-1"
                className="h-8 text-sm"
              />
            </div>
            <div className="flex-[2]">
              <label className="text-xs text-muted-foreground mb-1 block">
                API Key
              </label>
              <Input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                type="password"
                className="h-8 text-sm"
              />
            </div>
            <div className="w-24">
              <label className="text-xs text-muted-foreground mb-1 block">
                Quota
              </label>
              <Input
                value={quota}
                onChange={(e) => setQuota(e.target.value)}
                placeholder="0=∞"
                className="h-8 text-sm"
              />
            </div>
            <Button onClick={addKey} size="sm" className="h-8">
              <Plus size={14} className="mr-1" /> Add
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Key list */}
      {keys.length === 0 ? (
        <p className="text-muted-foreground text-sm text-center py-8">
          No API keys configured
        </p>
      ) : (
        <div className="space-y-2">
          {keys.map((key) => (
            <Card key={key.id}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-foreground text-sm">
                    {key.label}
                  </span>
                  <Badge
                    variant={key.isPaused ? "destructive" : "default"}
                    className="text-xs"
                  >
                    {key.isPaused ? "● paused" : "● active"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                  <span>{key.maskedKey}</span>
                  <span>
                    {key.quotaUsed} / {key.quotaLimit || "∞"}
                  </span>
                </div>
                <div className="h-1 bg-muted rounded mb-2">
                  <div
                    className="h-full bg-primary rounded transition-all"
                    style={{
                      width: key.quotaLimit
                        ? `${Math.min(100, (key.quotaUsed / key.quotaLimit) * 100)}%`
                        : "0%",
                    }}
                  />
                </div>
                <div className="flex justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => togglePause(key.id)}
                    className="h-7 text-xs text-muted-foreground hover:text-foreground"
                  >
                    {key.isPaused ? (
                      <Play size={12} className="mr-1" />
                    ) : (
                      <Pause size={12} className="mr-1" />
                    )}
                    {key.isPaused ? "Resume" : "Pause"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => deleteKey(key.id)}
                    className="h-7 text-xs text-destructive hover:text-destructive/80"
                  >
                    <Trash2 size={12} className="mr-1" /> Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
