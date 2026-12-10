import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Program } from "../models/program";
import { serializeProgram } from "../models/programJson";
import {
  OPENAI_MODELS,
  getProgramEditFailureResponse,
  requestProgramEdit,
  type OpenAiModel,
  type ProgramEditProposal,
} from "../models/openAiEditing";

interface AiEditingDialogProps {
  program: Program;
  onApply: (program: Program) => void;
  onClose: () => void;
}

export function AiEditingDialog({
  program,
  onApply,
  onClose,
}: AiEditingDialogProps) {
  const [apiKey, setApiKey] = useState("");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState<OpenAiModel>(OPENAI_MODELS[0]);
  const [proposal, setProposal] = useState<ProgramEditProposal | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedResponse, setFailedResponse] = useState<string | null>(null);
  const requestControllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => requestControllerRef.current?.abort(),
    [],
  );

  const applicableProgram =
    proposal?.changed === true ? proposal.program : null;
  const hasChanges =
    applicableProgram !== null &&
    serializeProgram(applicableProgram) !== serializeProgram(program);

  async function generateProposal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setIsLoading(true);
    setError(null);
    setFailedResponse(null);
    setProposal(null);

    try {
      const nextProposal = await requestProgramEdit(
        apiKey.trim(),
        program,
        prompt.trim(),
        model,
        controller.signal,
      );
      setProposal(nextProposal);
    } catch (requestError) {
      if (!controller.signal.aborted) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "The OpenAI request failed.",
        );
        setFailedResponse(getProgramEditFailureResponse(requestError));
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
      requestControllerRef.current = null;
    }
  }

  function saveFailedResponse() {
    if (failedResponse === null) {
      return;
    }

    const url = URL.createObjectURL(
      new Blob([failedResponse], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "slidetogether-openai-response.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="dialog-backdrop">
      <form
        className="program-dialog ai-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-edit-dialog-title"
        aria-describedby="ai-edit-description ai-edit-security-note"
        onSubmit={(event) => void generateProposal(event)}
      >
        <div className="program-dialog-heading">
          <span className="eyebrow">AI EDITING</span>
          <h2 id="ai-edit-dialog-title">Describe a program change</h2>
        </div>
        <p id="ai-edit-description" className="muted-copy">
          The assistant receives your prompt and the current program, then
          proposes an edit for you to review.
        </p>
        <p id="ai-edit-security-note" className="ai-edit-security-note">
          Your key is kept only in this dialog and is not saved. Your prompt and
          program are sent directly to OpenAI. OpenAI advises against using API
          keys in browser apps; use this at your own risk.
        </p>
        <label className="form-field">
          <span>OpenAI API key</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            required
            value={apiKey}
            onChange={(event) => setApiKey(event.currentTarget.value)}
          />
        </label>
        <label className="form-field">
          <span>What would you like to change?</span>
          <textarea
            autoFocus
            required
            rows={5}
            maxLength={4000}
            value={prompt}
            onChange={(event) => setPrompt(event.currentTarget.value)}
          />
        </label>
        <label className="form-field">
          <span>OpenAI model</span>
          <select
            value={model}
            onChange={(event) =>
              setModel(event.currentTarget.value as OpenAiModel)
            }
          >
            {OPENAI_MODELS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        {isLoading && (
          <p className="muted-copy" role="status">
            Generating a proposal…
          </p>
        )}
        {error && (
          <div className="load-error ai-edit-error" role="alert">
            <p>{error}</p>
            {failedResponse !== null && (
              <button
                className="text-button"
                type="button"
                onClick={saveFailedResponse}
              >
                Save model response
              </button>
            )}
          </div>
        )}
        {proposal && (
          <div className="ai-edit-proposal" role="status" aria-live="polite">
            <span className="eyebrow">PROPOSAL</span>
            <p>{proposal.summary}</p>
            {proposal.changed && (
              <>
                <p className="ai-edit-change-status">
                  The model reports program changes.
                </p>
                <p className="muted-copy">
                  Review the updated rink and timeline after applying. This
                  proposal will be one Undo step.
                </p>
              </>
            )}
            <details className="ai-edit-response">
              <summary>View model response</summary>
              <pre>{proposal.responseText}</pre>
            </details>
          </div>
        )}
        <div className="program-dialog-actions">
          <button
            className="button button-muted"
            type="button"
            onClick={onClose}
          >
            Cancel
          </button>
          {applicableProgram && (
            <button
              className="button button-primary"
              type="button"
              disabled={!hasChanges}
              onClick={() => onApply(applicableProgram)}
            >
              Apply changes
            </button>
          )}
          <button
            className="button button-muted"
            type="submit"
            disabled={isLoading}
          >
            {isLoading ? "Working…" : "Generate proposal"}
          </button>
        </div>
      </form>
    </div>
  );
}
