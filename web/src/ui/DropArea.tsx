import { useRef, useState, type DragEvent } from "react";
import { Button } from "./Button";
import { canPickFolder, filesFromDrop } from "./dropped";

export function DropArea({ onFiles, onError }: { onFiles(files: File[]): void; onError(): void }) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [showFolder] = useState(canPickFolder);

  const picked = (input: HTMLInputElement) => {
    const list = Array.from(input.files ?? []);
    input.value = ""; // picking the same files again must fire change again
    if (list.length > 0) onFiles(list);
  };

  const over = (e: DragEvent) => {
    e.preventDefault();
  };
  const enter = (e: DragEvent) => {
    e.preventDefault();
    depth.current++;
    setDragging(true);
  };
  const leave = () => {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    filesFromDrop(e.dataTransfer).then(
      (list) => {
        if (list.length > 0) onFiles(list);
      },
      (error: unknown) => {
        console.error(error);
        onError();
      },
    );
  };

  return (
    <div
      role="group"
      aria-label="Drop your files here"
      className={`drop-area${dragging ? " dragging" : ""}`}
      onDragEnter={enter}
      onDragOver={over}
      onDragLeave={leave}
      onDrop={drop}
    >
      <p className="drop-copy">Drop your files here</p>
      <p className="t-small subtle">A .zip, .json or .txt file, or a folder.</p>
      <div className="drop-actions">
        <Button variant="primary" onClick={() => files.current?.click()}>
          Choose files
        </Button>
        {showFolder && <Button onClick={() => folder.current?.click()}>Choose a folder</Button>}
      </div>
      <input
        ref={files}
        data-testid="file-input"
        type="file"
        hidden
        multiple
        accept=".txt,.zip,.json"
        onChange={(e) => picked(e.currentTarget)}
      />
      {showFolder && (
        <input
          ref={folder}
          data-testid="folder-input"
          type="file"
          hidden
          multiple
          webkitdirectory=""
          onChange={(e) => picked(e.currentTarget)}
        />
      )}
    </div>
  );
}
