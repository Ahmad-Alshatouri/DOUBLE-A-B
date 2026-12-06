/* Deskora — Drag task cards onto board columns or calendar days */
(function (global) {
  "use strict";

  global.Deskora.bindTaskDrag = function (container, { target, insertionPoint, onDrop }) {
    let source;
    let destination;
    let before;

    function clearTarget() {
      destination?.classList.remove("task-drop-target");
      before?.classList.remove("task-drop-before");
      destination = null;
      before = null;
    }

    function clearDrag() {
      source?.classList.remove("task-dragging");
      source = null;
      clearTarget();
    }

    container.addEventListener("dragstart", (event) => {
      const card = event.target.closest('[draggable="true"][data-task-drag]');
      if (!card || !event.dataTransfer) return;
      clearDrag();
      source = card;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", card.dataset.taskDrag);
      card.classList.add("task-dragging");
    });

    container.addEventListener("dragover", (event) => {
      const candidate = event.target.closest(target);
      if (!source || !candidate || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const point = insertionPoint?.(candidate, source, event.clientY);
      if (destination === candidate && before === point) return;
      clearTarget();
      destination = candidate;
      before = point;
      destination.classList.add("task-drop-target");
      before?.classList.add("task-drop-before");
    });

    container.addEventListener("dragleave", (event) => {
      if (destination && (!(event.relatedTarget instanceof Node) || !destination.contains(event.relatedTarget))) clearTarget();
    });
    container.addEventListener("dragend", clearDrag);

    container.addEventListener("drop", (event) => {
      const candidate = event.target.closest(target);
      if (!source || !candidate) return;
      event.preventDefault();
      const id = source.dataset.taskDrag;
      const beforeId = destination === candidate ? before?.dataset.taskDrag : undefined;
      clearDrag();
      onDrop(id, candidate, beforeId);
    });
  };
})(window);
