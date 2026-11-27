export type GuideId = 'studio' | 'archives' | 'orion' | 'xdesign';
export type CoachStep = { selector?: string; title: string; body: string };

export const GUIDE_NAMES: Record<GuideId, string> = {
  studio: 'Studio quick tour', archives: 'Archives 47 guide', orion: 'Orion guide', xdesign: 'XDesign guide',
};

export const APP_GUIDES = ['archives', 'orion', 'xdesign'] as const;

const APP_INTROS: Record<typeof APP_GUIDES[number], CoachStep> = {
  archives: { title: 'Archives 47', body: 'Your personal knowledge space for notes, journals, projects and media. Keep ideas connected, collect references and ask questions across your archive.' },
  orion: { title: 'Orion', body: 'Your coding workspace for building and running software. Work with project files, an editor, terminal and AI assistant in one place.' },
  xdesign: { title: 'XDesign', body: 'Your visual studio for designs, images, webpages, presentations and motion. Build on the canvas, refine layers and effects, or create with an AI assistant.' },
};

export const COACH_STEPS: CoachStep[] = [
  { selector: '.ot-dock', title: 'Your dock', body: 'Every app lives here. Click an icon to open it as a window you can move, resize and full-screen.' },
  { selector: '[data-coach="spotlight"]', title: 'Spotlight · ⌘K', body: 'One box to search apps, files and notes — and to run any command. Type “>” to search commands only.' },
  { selector: '[data-coach="app-archives"]', title: 'Archives 47 · ⌘1', body: 'Your notes, journal, projects and media. Capture with ⌘⇧N; ask your whole archive with ⌘⇧A.' },
  { selector: '[data-coach="app-orion"]', title: 'Orion · ⌘2', body: 'Open a folder to work with files, an editor, terminal and assistant. Start the Orion guide from Help for a closer look.' },
  { selector: '[data-coach="app-xdesign"]', title: 'XDesign · ⌘3', body: 'Start a design, image or FX project. Each app has its own guide in Help and Spotlight. Press ⌘L any time for R.O.S.I.E.' },
];

const ARCHIVES: CoachStep[] = [
  { selector: '.ar-sidebar', title: 'Your library', body: 'Use the sidebar to move between Today, notes, journals, projects, media and mood boards. Search, collections and tags help you find things again. If the sidebar is hidden, show it with the toolbar’s left-panel button.' },
  { selector: '[data-coach="archives-create"]', title: 'Capture something', body: 'The plus button follows your current view: create a note, journal entry or project, start a mood board, or import media. Quick Capture · ⌘⇧N works from anywhere in Studio.' },
  { selector: '.ar-view-host', title: 'Read, write and connect', body: 'Your selected view opens here. Notes support rich blocks and [[links]] to other notes. Media and mood boards keep visual work alongside your writing.' },
  { selector: '[data-coach="archives-assistant"]', title: 'Ask your archive', body: 'This button shows or hides the assistant rail. Choose a connected model in its picker, then ask about your work. The toolbar’s Share menu holds import and export actions.' },
];

const ORION_HOME: CoachStep[] = [
  { selector: '.or-home-header', title: 'Your coding workspace', body: 'Orion works with folders on your Mac. Opening a project brings its files, editor, terminal and assistant into one workspace.' },
  { selector: '.or-home-actions-row', title: 'Open or create a project', body: 'Open folder selects an existing project. New project creates a starting folder. The guide only shows these controls; your files stay unchanged until you choose an action.' },
  { selector: '.or-home-grid, .or-home-empty', title: 'Pick up recent work', body: 'Recent projects appear here after you open them. Choose a project to return to it, or use Open folder for another workspace.' },
  { selector: '.or-home', title: 'When your project is open', body: 'Browse files in Explorer, use Search or Source Control, and work in editor tabs. The workspace also hosts the terminal and assistant. Run “Orion guide” again inside a project to tour those panels.' },
];

const ORION_WORKSPACE: CoachStep[] = [
  { selector: '.or-sidebar', title: 'Files, search and changes', body: 'The sidebar switches between Explorer, Search and Source Control. Open files from Explorer, search across the project, and review changes before staging them.' },
  { selector: '.monaco-editor, .or-empty-editor', title: 'Your editor', body: 'Open a file to edit it in tabs. Select code for an inline edit, or split panels to compare files. Review suggested changes before accepting them.' },
  { selector: '.or-agent-panel, .ot-claude-rail', title: 'Work with an assistant', body: 'Choose a connected model or agent in the assistant’s picker. Add the relevant context and describe the change you want. If the panel is hidden, use View or Spotlight to show it.' },
  { selector: '.or-statusbar', title: 'Run and check your work', body: 'The status bar shows project and file information. Use View or Spotlight to open Terminal, Preview or other panels. You can replay this guide from Help at any time.' },
];

const XDESIGN_HOME: CoachStep[] = [
  { selector: '.xd-home-header', title: 'Your design workspace', body: 'XDesign keeps design, image and FX projects together. Start something new or open a saved XDesign project from the header.' },
  { selector: '.xd-home-start-grid', title: 'Choose a starting point', body: 'Pick a blank canvas, webpage, slide deck, motion, image generator or FX scene. Some options open an assistant flow; generation begins when you submit your request.' },
  { selector: '.xd-home-grid, .xd-home-empty', title: 'Return to your projects', body: 'Saved projects appear in Recent with their previews. Open a card to continue. Its menu lets you rename or remove a project when you choose.' },
  { selector: '.xd-home', title: 'Inside a project', body: 'Use the workspace’s tools, layers and properties to shape your work. The assistant has its own model picker. Run “XDesign guide” again in a project to tour its controls.' },
];

const XDESIGN_WORKSPACE: CoachStep[] = [
  { selector: '.xd-tabs, .xd-ps-menubar, .xd-fx-toolbar', title: 'Projects and files', body: 'Project tabs keep your work organized. File actions open and save projects; the available controls follow your current design, image or FX workspace.' },
  { selector: '.xd-pencil-layers, .xd-editor-panel-left, .xd-photo-layers, .xd-fx-layers', title: 'Tools and layers', body: 'Choose a tool for the task, then select the object, image layer or FX layer you want to change. Layer order controls how the composition is built.' },
  { selector: '.xd-pencil-properties, .xd-editor-panel-right, .xd-photo-properties, .xd-fx-inspector', title: 'Refine the details', body: 'Properties follow your selection. Adjust layout, appearance or effect settings here, then review the result on the canvas. Hidden panels can be restored from the workspace menus.' },
  { selector: '.xd-claude-rail, .xd-claude-fab, [aria-label="Open design partner"], .ot-claude-rail, .xd-fx-assist', title: 'Create with an assistant', body: 'Open the workspace assistant and choose a connected model before submitting a prompt. Review the generated result, then use the workspace’s export or save actions when it is ready.' },
];

export function guideSteps(guide: GuideId, home = false): CoachStep[] {
  if (guide === 'archives') return [APP_INTROS.archives, ...ARCHIVES];
  if (guide === 'orion') return [APP_INTROS.orion, ...(home ? ORION_HOME : ORION_WORKSPACE)];
  if (guide === 'xdesign') return [APP_INTROS.xdesign, ...(home ? XDESIGN_HOME : XDESIGN_WORKSPACE)];
  return COACH_STEPS;
}
