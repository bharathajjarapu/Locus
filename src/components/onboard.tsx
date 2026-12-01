import { useState } from "react";
import { Mark } from "@/components/header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { preload, useModel } from "@/lib/llm";

// Downloads the first model and welcomes the user.
export function Onboard({ onDone }: { onDone: (name: string) => void }) {
  const [name, setName] = useState("");
  const { model, status, progress, error } = useModel();

  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-10 sm:p-8">
      <div className="w-full max-w-md">
        <Mark />
        <Card className="mt-7 gap-7 overflow-visible rounded-none border-0 border-t bg-transparent pt-7 pb-0 [--card-spacing:0px]">
          <CardHeader className="gap-3">
            <CardTitle><h1 className="text-3xl leading-tight font-semibold tracking-[-0.035em] text-balance sm:text-4xl">Set up your chat</h1></CardTitle>
            <CardDescription className="text-base leading-relaxed">
              Chat with {model.name} on this device. Download the {model.size} model to get started.
            </CardDescription>
          </CardHeader>
          <form className="space-y-6" onSubmit={(event) => {
            event.preventDefault();
            if (status === "ready" && name.trim()) onDone(name.trim());
            else if (status === "idle" || status === "error") void preload();
          }}>
            <CardContent className="space-y-6">
              <Field>
                <FieldLabel htmlFor="name">Your name</FieldLabel>
                <Input id="name" name="name" autoComplete="given-name" aria-describedby="name-help" className="h-11 bg-card dark:bg-card" value={name} placeholder="Ada" onChange={(event) => setName(event.target.value)} />
                <FieldDescription id="name-help">Used in your greeting and by the local model.</FieldDescription>
              </Field>
              {status !== "idle" && (
                <Field>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <p role="status" className="font-medium">{status === "ready" ? "Ready to chat" : status === "error" ? "Download interrupted" : `Downloading ${model.name}`}</p>
                    {status === "loading" && <span className="text-muted-foreground tabular-nums">{Math.round(progress * 100)}%</span>}
                  </div>
                  <Progress aria-label="Model download" value={Math.round(progress * 100)} />
                </Field>
              )}
              {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            </CardContent>
            <CardFooter className="border-0 bg-transparent p-0">
              <Button type="submit" className="h-11 w-full" disabled={status === "loading" || (status === "ready" && !name.trim())}>
                {status === "loading" && <Spinner />}
                {status === "ready" ? "Open chat" : status === "error" ? "Retry download" : status === "loading" ? "Downloading…" : "Download model"}
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    </main>
  );
}
