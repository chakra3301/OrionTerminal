import { createStore } from "zustand/vanilla";
import type { EmpTask } from "./empTask";

export const empContext = createStore(() => ({ tasks: [] as Array<{
  thread_id: string;
  agent: string;
  project: string;
  status: EmpTask["state"];
}> }));

export function publishEmpContext(tasks: Array<EmpTask | undefined>): void {
  empContext.setState({
    tasks: tasks.flatMap(task => task?.threadId ? [{
      thread_id: task.threadId,
      agent: task.request.agent.slice(0, 120),
      project: task.request.project.slice(0, 120),
      status: task.state,
    }] : []).slice(-5),
  });
}
