// The note on this page itself, for whoever comes here without a repair site: once confirmed it is there today when a repair
// site opens this page's window in the same browser (bridge/note-window.js).
import { DoorNote } from "./door-note.js";

const root = document.querySelector("#your-note");
new DoorNote(root, {
  onRight() {
    root.querySelector(".kept")?.remove();
    root.append(Object.assign(document.createElement("p"), { className: "kept", role: "status",
      textContent: "This browser keeps your note for today. When a repair site opens this page's window, the answers go by it." }));
  },
});
