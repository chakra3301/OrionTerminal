import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { ROSIE_COMMANDS } from "./slashCommands";

type Command = typeof ROSIE_COMMANDS[number];

export function RosieCommandList({ id, commands, active, onChoose }: {
  id: string;
  commands: Command[];
  active: Command;
  onChoose: (command: Command) => void;
}) {
  const activeRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  return (
    <ul id={id} className="ot-rosie-commands" role="listbox" aria-label="Rosie commands">
      {commands.map(command => (
        <li key={command.name} id={id + command.name} role="option" aria-selected={command === active}
          ref={command === active ? activeRef : undefined}
          onMouseDown={event => event.preventDefault()} onClick={() => onChoose(command)}>
          <code>{command.name}</code>
          <span>{command.description}</span>
        </li>
      ))}
    </ul>
  );
}

export function RosieCommandGuide({ mode, onClose }: { mode: "help" | "commands"; onClose: () => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [mode]);

  return (
    <section className="ot-rosie-commands ot-rosie-command-guide" aria-labelledby={id}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}>
      <header>
        <h2 id={id} ref={heading} tabIndex={-1}>{mode === "help" ? "Rosie command help" : "Rosie commands"}</h2>
        <button type="button" className="iconbtn" aria-label="Close command help" onClick={onClose}><X size={14} /></button>
      </header>
      {mode === "help" && <p>Type <code>/</code> to find a command. Pick one with the arrow keys and Enter, then fill in the details and send it. Quoted project, board and agent names should match the names in your apps. Use <code>m</code>, <code>h</code> or <code>d</code> for a scheduled delay.</p>}
      <dl>
        {ROSIE_COMMANDS.map(command => (
          <div key={command.name}>
            <dt><code>{command.name}</code></dt>
            <dd>{command.description}</dd>
            {mode === "help" && command.examples?.map(example => <dd key={example}><code>{example}</code></dd>)}
          </div>
        ))}
      </dl>
    </section>
  );
}
