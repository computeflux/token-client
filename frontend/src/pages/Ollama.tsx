import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Play, Square, RefreshCw } from "lucide-react";
import {
  ListModels,
  CreateModel,
  StartModel,
  StopModel,
  DeleteModel,
} from "../../wailsjs/go/main/App";

interface OllamaModel {
  name: string;
  port: number;
  containerId: string;
  isActive: boolean;
  error?: string;
}

export default function OllamaPage() {
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [name, setName] = useState("");
  const [port, setPort] = useState("11434");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await ListModels();
      setModels(list || []);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addModel = async () => {
    if (!name) return;
    setLoading(true);
    try {
      const result = await CreateModel(name, parseInt(port) || 11434);
      if (result.error) {
        alert(result.error);
      } else {
        setName("");
        setPort("11434");
        refresh();
      }
    } catch (e: any) {
      alert(e?.toString?.() || String(e));
    } finally {
      setLoading(false);
    }
  };

  const toggleModel = async (model: OllamaModel) => {
    setLoading(true);
    try {
      if (model.isActive) {
        await StopModel(model.name);
      } else {
        await StartModel(model.name);
      }
      refresh();
    } catch (e: any) {
      alert(e?.toString?.() || String(e));
    } finally {
      setLoading(false);
    }
  };

  const deleteModel = async (model: OllamaModel) => {
    setLoading(true);
    try {
      await DeleteModel(model.name);
      refresh();
    } catch (e: any) {
      alert(e?.toString?.() || String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-bold text-foreground">Ollama Models</h2>
        <Button variant="ghost" size="sm" onClick={refresh} className="h-7">
          <RefreshCw size={14} className="mr-1" /> Refresh
        </Button>
      </div>

      <Card className="mb-3">
        <CardContent className="p-3">
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label className="text-xs text-muted-foreground mb-1 block">
                Model
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="llama3, qwen2.5..."
                className="h-8 text-sm"
              />
            </div>
            <div className="w-20">
              <label className="text-xs text-muted-foreground mb-1 block">
                Port
              </label>
              <Input
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="11434"
                className="h-8 text-sm"
              />
            </div>
            <Button
              onClick={addModel}
              size="sm"
              className="h-8"
              disabled={loading}
            >
              <Plus size={14} className="mr-1" /> Add
            </Button>
          </div>
        </CardContent>
      </Card>

      {models.length === 0 ? (
        <p className="text-muted-foreground text-sm text-center py-8">
          No models — add one to create a Docker container
        </p>
      ) : (
        <div className="space-y-2">
          {models.map((model) => (
            <Card key={model.name}>
              <CardContent className="p-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-foreground text-sm">
                    {model.name}
                  </span>
                  <Badge
                    variant={model.isActive ? "default" : "secondary"}
                    className="text-xs"
                  >
                    {model.isActive ? "● running" : "○ stopped"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mb-2">
                  port {model.port} · container {model.containerId || "—"}
                </p>
                <div className="flex justify-end gap-1">
                  <Button
                    variant={model.isActive ? "destructive" : "default"}
                    size="sm"
                    onClick={() => toggleModel(model)}
                    className="h-7 text-xs"
                    disabled={loading}
                  >
                    {model.isActive ? (
                      <Square size={12} className="mr-1" />
                    ) : (
                      <Play size={12} className="mr-1" />
                    )}
                    {model.isActive ? "Stop" : "Start"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => deleteModel(model)}
                    className="h-7 text-xs text-destructive hover:text-destructive/80"
                    disabled={loading}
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
