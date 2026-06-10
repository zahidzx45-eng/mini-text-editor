/**
 * PixelCraft - Modern Web-based Graphic Editor
 * Core Application Script
 */

// Helper: Generate Unique ID
function generateId() {
  return 'pc_' + Math.random().toString(36).substr(2, 9);
}

// Helper: Point rotation around a pivot
function rotatePoint(x, y, cx, cy, angleDegrees) {
  const rad = (angleDegrees * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return {
    x: cx + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: cy + dx * Math.sin(rad) + dy * Math.cos(rad)
  };
}

// Helper: Distance between two points
function distance(p1, p2) {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

// Helper: Check if point is inside triangle
function isPointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const v0x = cx - ax, v0y = cy - ay;
  const v1x = bx - ax, v1y = by - ay;
  const v2x = px - ax, v2y = py - ay;

  const dot00 = v0x * v0x + v0y * v0y;
  const dot01 = v0x * v1x + v0y * v1y;
  const dot02 = v0x * v2x + v0y * v2y;
  const dot11 = v1x * v1x + v1y * v1y;
  const dot12 = v1x * v2x + v1y * v2y;

  const invDenom = 1 / (dot00 * dot11 - dot01 * dot01);
  const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
  const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

  return (u >= 0) && (v >= 0) && (u + v < 1);
}

// Helper: Check if point is close to line segment
function distanceToSegment(px, py, x1, y1, x2, y2) {
  const A = px - x1;
  const B = py - y1;
  const C = x2 - x1;
  const D = y2 - y1;

  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = -1;
  if (lenSq !== 0) param = dot / lenSq;

  let xx, yy;
  if (param < 0) {
    xx = x1;
    yy = y1;
  } else if (param > 1) {
    xx = x2;
    yy = y2;
  } else {
    xx = x1 + param * C;
    yy = y1 + param * D;
  }

  return Math.hypot(px - xx, py - yy);
}

// --- STATE MANAGEMENT ---
class EditorState {
  constructor() {
    this.canvasWidth = 800;
    this.canvasHeight = 600;
    this.canvasBg = '#ffffff';
    this.projectName = 'My Awesome Design';
    
    this.objects = [];       // Vector shapes list
    this.selectedIds = [];   // List of selected object IDs
    this.activeTool = 'select'; // select, pencil, brush, eraser, rect, circle, triangle, line, text
    
    // Zoom & Pan
    this.zoom = 1.0;
    this.pan = { x: 0, y: 0 };
    
    this.gridVisible = true;
    this.snapToGrid = true;
    
    // Current tool styles/settings
    this.toolSettings = {
      fillType: 'solid',      // solid, gradient, none
      fillColor: '#6366f1',
      fillColor2: '#8b5cf6',
      gradientAngle: 90,
      strokeColor: '#000000',
      strokeWidth: 2,
      borderRadius: 0,
      opacity: 100,           // percentage
      fontSize: 24,
      fontFamily: 'Outfit',
      bold: false,
      italic: false,
      underline: false
    };

    // History (Undo/Redo)
    this.undoStack = [];
    this.redoStack = [];
    
    // Clipboard
    this.clipboard = null;
  }

  // Save current frame into undo stack
  pushHistory() {
    // Deep clone the objects array
    const stateClone = JSON.stringify(this.objects);
    
    // Check if state is identical to last history item to avoid duplicates
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === stateClone) {
      return;
    }
    
    this.undoStack.push(stateClone);
    this.redoStack = []; // Clear redo stack on new action
    
    if (this.undoStack.length > 50) {
      this.undoStack.shift(); // Limit history depth
    }
    
    this.updateUndoRedoButtons();
  }

  undo() {
    if (this.undoStack.length === 0) return;
    
    // Save current state to redo
    const currentClone = JSON.stringify(this.objects);
    this.redoStack.push(currentClone);
    
    // Pop last state
    const prevState = this.undoStack.pop();
    this.objects = JSON.parse(prevState);
    this.selectedIds = []; // Clear selection for safety
    this.updateUndoRedoButtons();
  }

  redo() {
    if (this.redoStack.length === 0) return;
    
    // Push current to undo
    const currentClone = JSON.stringify(this.objects);
    this.undoStack.push(currentClone);
    
    const nextState = this.redoStack.pop();
    this.objects = JSON.parse(nextState);
    this.selectedIds = []; // Clear selection
    this.updateUndoRedoButtons();
  }

  updateUndoRedoButtons() {
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = this.undoStack.length === 0;
    if (redoBtn) redoBtn.disabled = this.redoStack.length === 0;
  }

  // Serialization
  serialize() {
    return JSON.stringify({
      canvasWidth: this.canvasWidth,
      canvasHeight: this.canvasHeight,
      canvasBg: this.canvasBg,
      projectName: this.projectName,
      objects: this.objects
    });
  }

  deserialize(jsonStr) {
    try {
      const data = JSON.parse(jsonStr);
      this.canvasWidth = data.canvasWidth || 800;
      this.canvasHeight = data.canvasHeight || 600;
      this.canvasBg = data.canvasBg || '#ffffff';
      this.projectName = data.projectName || 'Untitled Design';
      this.objects = data.objects || [];
      this.selectedIds = [];
      this.undoStack = [];
      this.redoStack = [];
      this.updateUndoRedoButtons();
      return true;
    } catch (e) {
      console.error('Error loading project format', e);
      return false;
    }
  }
}

const state = new EditorState();

// --- VECTOR SHAPES RENDERING ENGINE ---
class ShapeRenderer {
  static drawObject(ctx, obj) {
    if (!obj.visible) return;
    
    ctx.save();
    
    // Opacity
    ctx.globalAlpha = (obj.opacity !== undefined ? obj.opacity : 100) / 100;
    
    // Center of object for rotation
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    
    // Rotate context
    ctx.translate(cx, cy);
    ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
    
    // Setup Fill
    let fillStyle = 'none';
    if (obj.fillType === 'solid') {
      fillStyle = obj.fillColor;
    } else if (obj.fillType === 'gradient') {
      const rad = (obj.gradientAngle * Math.PI) / 180;
      // Define a bounding gradient vector across shape bounds
      const r = Math.max(obj.width, obj.height) / 2;
      const x1 = cx - Math.cos(rad) * r;
      const y1 = cy - Math.sin(rad) * r;
      const x2 = cx + Math.cos(rad) * r;
      const y2 = cy + Math.sin(rad) * r;
      
      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, obj.fillColor || '#6366f1');
      grad.addColorStop(1, obj.fillColor2 || '#8b5cf6');
      fillStyle = grad;
    }
    
    // Setup Stroke
    ctx.strokeStyle = obj.strokeColor || '#000000';
    ctx.lineWidth = obj.strokeWidth !== undefined ? obj.strokeWidth : 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    // Render specific shape type
    switch (obj.type) {
      case 'rect':
        ctx.beginPath();
        const r = obj.borderRadius || 0;
        if (r > 0) {
          ctx.roundRect(obj.x, obj.y, obj.width, obj.height, Math.min(r, obj.width/2, obj.height/2));
        } else {
          ctx.rect(obj.x, obj.y, obj.width, obj.height);
        }
        
        if (fillStyle !== 'none') {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (ctx.lineWidth > 0) {
          ctx.stroke();
        }
        break;
        
      case 'circle':
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.abs(obj.width / 2), Math.abs(obj.height / 2), 0, 0, 2 * Math.PI);
        if (fillStyle !== 'none') {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (ctx.lineWidth > 0) {
          ctx.stroke();
        }
        break;
        
      case 'triangle':
        ctx.beginPath();
        ctx.moveTo(obj.x + obj.width / 2, obj.y);
        ctx.lineTo(obj.x + obj.width, obj.y + obj.height);
        ctx.lineTo(obj.x, obj.y + obj.height);
        ctx.closePath();
        if (fillStyle !== 'none') {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (ctx.lineWidth > 0) {
          ctx.stroke();
        }
        break;
        
      case 'line':
        ctx.beginPath();
        ctx.moveTo(obj.x, obj.y);
        ctx.lineTo(obj.x + obj.width, obj.y + obj.height);
        if (ctx.lineWidth > 0) {
          ctx.stroke();
        }
        break;
        
      case 'text':
        ctx.beginPath();
        let fontStyle = '';
        if (obj.italic) fontStyle += 'italic ';
        if (obj.bold) fontStyle += 'bold ';
        ctx.font = `${fontStyle}${obj.fontSize || 24}px "${obj.fontFamily || 'Outfit'}"`;
        ctx.textBaseline = 'top';
        
        // Wrap text to width if needed
        const lines = (obj.text || '').split('\n');
        ctx.fillStyle = fillStyle !== 'none' ? fillStyle : '#000000';
        
        let currY = obj.y;
        const lineHeight = (obj.fontSize || 24) * 1.25;
        
        for (let i = 0; i < lines.length; i++) {
          ctx.fillText(lines[i], obj.x, currY);
          
          if (obj.underline) {
            // Draw manual underline decoration
            const textWidth = ctx.measureText(lines[i]).width;
            ctx.save();
            ctx.strokeStyle = ctx.fillStyle;
            ctx.lineWidth = Math.max(1, (obj.fontSize || 24) / 15);
            ctx.beginPath();
            ctx.moveTo(obj.x, currY + (obj.fontSize || 24) + 2);
            ctx.lineTo(obj.x + textWidth, currY + (obj.fontSize || 24) + 2);
            ctx.stroke();
            ctx.restore();
          }
          currY += lineHeight;
        }
        break;
        
      case 'image':
        if (obj._imgElement) {
          try {
            ctx.drawImage(obj._imgElement, obj.x, obj.y, obj.width, obj.height);
          } catch(e) {
            // fallback
            ctx.fillStyle = '#cccccc';
            ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
          }
        } else if (obj.imgSrc) {
          // Lazy load and cache image object
          const img = new Image();
          img.src = obj.imgSrc;
          img.onload = () => {
            obj._imgElement = img;
            // Trigger redrawing once loaded
            if (window.editorCanvasEngine) window.editorCanvasEngine.draw();
          };
          ctx.fillStyle = '#eaeaea';
          ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
        }
        
        // Draw image boundary border if needed
        if (ctx.lineWidth > 0) {
          ctx.beginPath();
          ctx.rect(obj.x, obj.y, obj.width, obj.height);
          ctx.stroke();
        }
        break;
        
      case 'path':
        if (obj.points && obj.points.length > 0) {
          ctx.beginPath();
          // Render points scaled within current x,y width,height
          const drawPoint = (pt) => {
            const px = obj.x + pt.rx * obj.width;
            const py = obj.y + pt.ry * obj.height;
            return { x: px, y: py };
          };
          
          const start = drawPoint(obj.points[0]);
          ctx.moveTo(start.x, start.y);
          
          for (let i = 1; i < obj.points.length; i++) {
            const pt = drawPoint(obj.points[i]);
            ctx.lineTo(pt.x, pt.y);
          }
          
          if (fillStyle !== 'none' && fillStyle !== '') {
            ctx.fillStyle = fillStyle;
            ctx.fill();
          }
          
          if (ctx.lineWidth > 0) {
            ctx.stroke();
          }
        }
        break;
    }
    
    ctx.restore();
  }
  
  // Point inclusion test taking rotation into account
  static isPointInObject(px, py, obj) {
    if (!obj.visible) return false;
    
    // Translate point to local unrotated space
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    
    const localPt = rotatePoint(px, py, cx, cy, -obj.rotation);
    const lx = localPt.x;
    const ly = localPt.y;
    
    // Perform boundary check depending on shape
    switch (obj.type) {
      case 'rect':
      case 'text':
      case 'image':
        return lx >= obj.x && lx <= obj.x + obj.width &&
               ly >= obj.y && ly <= obj.y + obj.height;
               
      case 'circle':
        const rx = obj.width / 2;
        const ry = obj.height / 2;
        if (rx === 0 || ry === 0) return false;
        const normX = (lx - cx) / rx;
        const normY = (ly - cy) / ry;
        return (normX * normX + normY * normY) <= 1.0;
        
      case 'triangle':
        return isPointInTriangle(
          lx, ly,
          obj.x + obj.width / 2, obj.y,
          obj.x, obj.y + obj.height,
          obj.x + obj.width, obj.y + obj.height
        );
        
      case 'line':
        return distanceToSegment(lx, ly, obj.x, obj.y, obj.x + obj.width, obj.y + obj.height) < Math.max(8, obj.strokeWidth);
        
      case 'path':
        // Check bounding box first
        if (lx < obj.x || lx > obj.x + obj.width || ly < obj.y || ly > obj.y + obj.height) {
          return false;
        }
        
        // Match segments distance
        if (obj.points && obj.points.length > 0) {
          for (let i = 0; i < obj.points.length - 1; i++) {
            const p1 = { x: obj.x + obj.points[i].rx * obj.width, y: obj.y + obj.points[i].ry * obj.height };
            const p2 = { x: obj.x + obj.points[i+1].rx * obj.width, y: obj.y + obj.points[i+1].ry * obj.height };
            if (distanceToSegment(lx, ly, p1.x, p1.y, p2.x, p2.y) < Math.max(8, obj.strokeWidth)) {
              return true;
            }
          }
        }
        return false;
    }
    
    return false;
  }
}

// --- CANVAS GRAPHICS ENGINE ---
class CanvasEngine {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    
    this.activeAction = null; // select, move, resize, rotate, create, pan, marquee
    this.actionStartData = null;
    
    this.alignmentGuides = []; // lines to draw
    
    this.initCanvasSize();
    this.setupListeners();
    
    window.editorCanvasEngine = this;
  }

  initCanvasSize() {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = state.canvasWidth * dpr;
    this.canvas.height = state.canvasHeight * dpr;
    
    this.canvas.style.width = state.canvasWidth + 'px';
    this.canvas.style.height = state.canvasHeight + 'px';
    
    this.ctx.resetTransform();
    this.ctx.scale(dpr, dpr);
  }

  // Draw main viewport graphics loop
  draw() {
    this.ctx.save();
    
    // Clear viewport container bounds
    this.ctx.clearRect(0, 0, state.canvasWidth, state.canvasHeight);
    
    // Fill canvas background
    this.ctx.fillStyle = state.canvasBg;
    this.ctx.fillRect(0, 0, state.canvasWidth, state.canvasHeight);
    
    // Apply pan & zoom relative to coordinate space
    this.ctx.translate(state.pan.x, state.pan.y);
    this.ctx.scale(state.zoom, state.zoom);
    
    // 1. Draw Grid pattern if toggled
    if (state.gridVisible) {
      this.drawGrid();
    }
    
    // 2. Draw Vector Objects (from bottom/first to top/last layer)
    for (let i = 0; i < state.objects.length; i++) {
      ShapeRenderer.drawObject(this.ctx, state.objects[i]);
    }
    
    // 3. Draw Alignment snap guides if active
    this.drawAlignmentGuides();
    
    // 4. Draw Selected Handles / Outlines
    this.drawSelectionUI();
    
    // 5. Draw active marquee selection box
    if (this.activeAction === 'marquee' && this.actionStartData) {
      this.drawMarqueeBox();
    }

    this.ctx.restore();
  }

  drawGrid() {
    const gridSpacing = 20;
    const majorSpacing = 100;
    
    this.ctx.save();
    
    // Calculate visible viewport bounds in canvas space to only draw grid in screen region
    // (Optimization: can just draw grid in canvas boundaries 0 to canvasWidth/Height)
    const w = state.canvasWidth;
    const h = state.canvasHeight;
    
    this.ctx.lineWidth = 0.5 / state.zoom;
    
    // Horizontal lines
    for (let y = 0; y <= h; y += gridSpacing) {
      this.ctx.strokeStyle = (y % majorSpacing === 0) ? 'var(--grid-line-major)' : 'var(--grid-line-color)';
      this.ctx.beginPath();
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(w, y);
      this.ctx.stroke();
    }
    
    // Vertical lines
    for (let x = 0; x <= w; x += gridSpacing) {
      this.ctx.strokeStyle = (x % majorSpacing === 0) ? 'var(--grid-line-major)' : 'var(--grid-line-color)';
      this.ctx.beginPath();
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, h);
      this.ctx.stroke();
    }
    
    ctx.restore();
  }

  drawAlignmentGuides() {
    if (this.alignmentGuides.length === 0) return;
    
    this.ctx.save();
    this.ctx.strokeStyle = '#ef4444'; // Red alignment guide
    this.ctx.lineWidth = 1 / state.zoom;
    this.ctx.setLineDash([4 / state.zoom, 4 / state.zoom]);
    
    this.alignmentGuides.forEach(guide => {
      this.ctx.beginPath();
      this.ctx.moveTo(guide.x1, guide.y1);
      this.ctx.lineTo(guide.x2, guide.y2);
      this.ctx.stroke();
    });
    
    this.ctx.restore();
  }

  drawSelectionUI() {
    if (state.selectedIds.length === 0) return;
    
    // If multiple selection, draw a dashed outer container enclosing all selected bounds
    if (state.selectedIds.length > 1) {
      const bounds = this.getMultiSelectionBounds();
      this.drawSelectionOutline(bounds.x, bounds.y, bounds.width, bounds.height, 0, true);
      return;
    }
    
    // Single selection: draw rotation, bounding borders, and 8 control handles
    const obj = state.objects.find(o => o.id === state.selectedIds[0]);
    if (!obj || !obj.visible) return;
    
    this.drawSelectionOutline(obj.x, obj.y, obj.width, obj.height, obj.rotation, false);
  }

  drawSelectionOutline(x, y, w, h, rotation, isMulti) {
    this.ctx.save();
    
    const cx = x + w / 2;
    const cy = y + h / 2;
    
    this.ctx.translate(cx, cy);
    this.ctx.rotate((rotation * Math.PI) / 180);
    this.ctx.translate(-cx, -cy);
    
    // Draw bounding box border
    this.ctx.strokeStyle = 'var(--primary)';
    this.ctx.lineWidth = 1.5 / state.zoom;
    if (isMulti) {
      this.ctx.setLineDash([4 / state.zoom, 4 / state.zoom]);
    }
    this.ctx.strokeRect(x, y, w, h);
    
    if (isMulti) {
      this.ctx.restore();
      return; // No edit handles for grouped multi-selections on viewport
    }
    
    // Draw rotation stem handle
    const stemLength = 24 / state.zoom;
    const rotHandleRadius = 5 / state.zoom;
    this.ctx.strokeStyle = 'var(--primary)';
    this.ctx.beginPath();
    this.ctx.moveTo(cx, y);
    this.ctx.lineTo(cx, y - stemLength);
    this.ctx.stroke();
    
    this.ctx.fillStyle = '#ffffff';
    this.ctx.beginPath();
    this.ctx.arc(cx, y - stemLength, rotHandleRadius, 0, 2 * Math.PI);
    this.ctx.fill();
    this.ctx.stroke();
    
    // Draw 8 Resizing handles
    const size = 7 / state.zoom;
    const hs = size / 2;
    this.ctx.fillStyle = '#ffffff';
    this.ctx.strokeStyle = 'var(--primary)';
    this.ctx.lineWidth = 1.5 / state.zoom;
    
    const handles = [
      { x: x, y: y },                 // TL (0)
      { x: x + w/2, y: y },           // TM (1)
      { x: x + w, y: y },             // TR (2)
      { x: x + w, y: y + h/2 },       // MR (3)
      { x: x + w, y: y + h },         // BR (4)
      { x: x + w/2, y: y + h },       // BM (5)
      { x: x, y: y + h },             // BL (6)
      { x: x, y: y + h/2 }            // ML (7)
    ];
    
    handles.forEach(h => {
      this.ctx.fillRect(h.x - hs, h.y - hs, size, size);
      this.ctx.strokeRect(h.x - hs, h.y - hs, size, size);
    });
    
    this.ctx.restore();
  }

  drawMarqueeBox() {
    this.ctx.save();
    this.ctx.strokeStyle = 'var(--primary)';
    this.ctx.lineWidth = 1 / state.zoom;
    this.ctx.fillStyle = 'rgba(99, 102, 241, 0.08)';
    
    const x = Math.min(this.actionStartData.x, this.actionStartData.currX);
    const y = Math.min(this.actionStartData.y, this.actionStartData.currY);
    const w = Math.abs(this.actionStartData.x - this.actionStartData.currX);
    const h = Math.abs(this.actionStartData.y - this.actionStartData.currY);
    
    this.ctx.fillRect(x, y, w, h);
    this.ctx.strokeRect(x, y, w, h);
    this.ctx.restore();
  }

  // Transform page mouse coordinates to Canvas Workspace coords
  screenToCanvasCoords(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    // Normalize according to styling bounds, scroll pans, and zoom parameters
    const x = (clientX - rect.left - state.pan.x) / state.zoom;
    const y = (clientY - rect.top - state.pan.y) / state.zoom;
    return { x, y };
  }

  getMultiSelectionBounds() {
    if (state.selectedIds.length === 0) return null;
    let minX = Infinity, minY = Infinity;
    let maxX = -Infinity, maxY = -Infinity;
    
    state.selectedIds.forEach(id => {
      const obj = state.objects.find(o => o.id === id);
      if (obj) {
        // Find corners of rotated shapes to make bounding box accurate
        const cx = obj.x + obj.width / 2;
        const cy = obj.y + obj.height / 2;
        const corners = [
          rotatePoint(obj.x, obj.y, cx, cy, obj.rotation),
          rotatePoint(obj.x + obj.width, obj.y, cx, cy, obj.rotation),
          rotatePoint(obj.x + obj.width, obj.y + obj.height, cx, cy, obj.rotation),
          rotatePoint(obj.x, obj.y + obj.height, cx, cy, obj.rotation)
        ];
        
        corners.forEach(c => {
          if (c.x < minX) minX = c.x;
          if (c.x > maxX) maxX = c.x;
          if (c.y < minY) minY = c.y;
          if (c.y > maxY) maxY = c.y;
        });
      }
    });
    
    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY
    };
  }

  // Detect click targeting: checks selection handles, shapes, etc.
  detectHit(canvasX, canvasY) {
    // 1. If single selected object, check its handles first
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj && obj.visible) {
        const handleHit = this.detectSelectionHandleHit(canvasX, canvasY, obj);
        if (handleHit !== -1) {
          return { type: 'handle', index: handleHit, object: obj };
        }
      }
    }
    
    // 2. Iterate objects backwards (from top to bottom layer) to select front-most first
    for (let i = state.objects.length - 1; i >= 0; i--) {
      const obj = state.objects[i];
      if (ShapeRenderer.isPointInObject(canvasX, canvasY, obj)) {
        return { type: 'object', object: obj };
      }
    }
    
    return { type: 'canvas' };
  }

  detectSelectionHandleHit(canvasX, canvasY, obj) {
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    
    // Transform hit point to unrotated space around center
    const localPt = rotatePoint(canvasX, canvasY, cx, cy, -obj.rotation);
    const lx = localPt.x;
    const ly = localPt.y;
    
    const size = 12 / state.zoom; // Interactive click margin
    const hs = size / 2;
    
    const x = obj.x;
    const y = obj.y;
    const w = obj.width;
    const h = obj.height;
    
    // Check 8 resize handles
    const handles = [
      { x: x, y: y },                 // TL (0)
      { x: x + w/2, y: y },           // TM (1)
      { x: x + w, y: y },             // TR (2)
      { x: x + w, y: y + h/2 },       // MR (3)
      { x: x + w, y: y + h },         // BR (4)
      { x: x + w/2, y: y + h },       // BM (5)
      { x: x, y: y + h },             // BL (6)
      { x: x, y: y + h/2 }            // ML (7)
    ];
    
    for (let i = 0; i < handles.length; i++) {
      const hn = handles[i];
      if (lx >= hn.x - hs && lx <= hn.x + hs && ly >= hn.y - hs && ly <= hn.y + hs) {
        return i;
      }
    }
    
    // Check rotation stem handle (located 24px above top middle)
    const stemLength = 24 / state.zoom;
    const rotY = y - stemLength;
    const rotX = x + w/2;
    if (lx >= rotX - hs && lx <= rotX + hs && ly >= rotY - hs && ly <= rotY + hs) {
      return 8; // Rotation Handle ID
    }
    
    return -1;
  }

  // MOUSE & CANVAS INTERACTION LISTENERS
  setupListeners() {
    let isPanningSpace = false;
    let isMouseDown = false;
    
    // Listen to space bar down/up for cursor panning
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        isPanningSpace = true;
        this.canvas.style.cursor = 'grab';
        e.preventDefault();
      }
    });
    
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        isPanningSpace = false;
        this.updateCursor();
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 1 || isPanningSpace) { // Middle click or Space Drag
        this.activeAction = 'pan';
        this.actionStartData = { startPan: { ...state.pan }, startMouse: { x: e.clientX, y: e.clientY } };
        this.canvas.style.cursor = 'grabbing';
        return;
      }
      
      if (e.button !== 0) return; // Left click only
      
      isMouseDown = true;
      const canvasPt = this.screenToCanvasCoords(e.clientX, e.clientY);
      
      // Handle tool behaviors
      if (state.activeTool !== 'select') {
        this.startCreationAction(canvasPt.x, canvasPt.y);
      } else {
        // SELECT TOOL ACTIONS
        const hit = this.detectHit(canvasPt.x, canvasPt.y);
        
        if (hit.type === 'handle') {
          // Resize or Rotate
          this.activeAction = (hit.index === 8) ? 'rotate' : 'resize';
          this.actionStartData = {
            handleIndex: hit.index,
            object: { ...hit.object }, // Clone initial stats
            startMouse: canvasPt,
            startWorldMouse: { x: e.clientX, y: e.clientY }
          };
        } else if (hit.type === 'object') {
          // Select Object
          const obj = hit.object;
          
          if (e.shiftKey) {
            // Multi-select toggle
            if (state.selectedIds.includes(obj.id)) {
              state.selectedIds = state.selectedIds.filter(id => id !== obj.id);
            } else {
              state.selectedIds.push(obj.id);
            }
          } else {
            // Single select (only clear if clicked object isn't already in selected group)
            if (!state.selectedIds.includes(obj.id)) {
              state.selectedIds = [obj.id];
            }
          }
          
          this.activeAction = 'move';
          this.actionStartData = {
            startMouse: canvasPt,
            // Store starting x/y position of all selected elements
            initialCoords: state.selectedIds.map(id => {
              const o = state.objects.find(item => item.id === id);
              return { id: o.id, x: o.x, y: o.y };
            })
          };
          
          updatePropertiesPanel();
          updateLayersPanel();
        } else {
          // Click empty space: marquee selection box or deselect
          if (!e.shiftKey) {
            state.selectedIds = [];
            updatePropertiesPanel();
            updateLayersPanel();
          }
          this.activeAction = 'marquee';
          this.actionStartData = { x: canvasPt.x, y: canvasPt.y, currX: canvasPt.x, currY: canvasPt.y };
        }
      }
      this.draw();
    });

    window.addEventListener('mousemove', (e) => {
      // Coordinate display status
      const statusPt = this.screenToCanvasCoords(e.clientX, e.clientY);
      const coordLabel = document.querySelector('.status-coord');
      if (coordLabel) {
        coordLabel.textContent = `X: ${Math.round(statusPt.x)}px, Y: ${Math.round(statusPt.y)}px`;
      }

      if (this.activeAction === 'pan' && this.actionStartData) {
        const dx = e.clientX - this.actionStartData.startMouse.x;
        const dy = e.clientY - this.actionStartData.startMouse.y;
        state.pan.x = this.actionStartData.startPan.x + dx;
        state.pan.y = this.actionStartData.startPan.y + dy;
        this.draw();
        return;
      }
      
      if (!isMouseDown || !this.activeAction || !this.actionStartData) return;
      
      const canvasPt = this.screenToCanvasCoords(e.clientX, e.clientY);
      
      switch (this.activeAction) {
        case 'create':
          this.updateCreationAction(canvasPt.x, canvasPt.y, e.shiftKey);
          break;
          
        case 'move':
          const dx = canvasPt.x - this.actionStartData.startMouse.x;
          const dy = canvasPt.y - this.actionStartData.startMouse.y;
          
          this.alignmentGuides = []; // Reset alignment lines
          
          // Apply snap-to-grid offset if snapped
          let snapDx = dx;
          let snapDy = dy;
          
          if (state.selectedIds.length === 1) {
            const originObj = this.actionStartData.initialCoords[0];
            const targetX = originObj.x + dx;
            const targetY = originObj.y + dy;
            
            let snappedX = targetX;
            let snappedY = targetY;
            
            if (state.snapToGrid) {
              snappedX = Math.round(targetX / 20) * 20;
              snappedY = Math.round(targetY / 20) * 20;
            }
            
            // Alignment Snapping and Guide generation (Bonus!)
            const targetW = state.objects.find(o => o.id === originObj.id).width;
            const targetH = state.objects.find(o => o.id === originObj.id).height;
            
            const alignResult = this.computeAlignmentSnapping(originObj.id, snappedX, snappedY, targetW, targetH);
            snappedX = alignResult.x;
            snappedY = alignResult.y;
            this.alignmentGuides = alignResult.guides;
            
            snapDx = snappedX - originObj.x;
            snapDy = snappedY - originObj.y;
          } else if (state.snapToGrid) {
            // Group grid snap
            snapDx = Math.round(dx / 20) * 20;
            snapDy = Math.round(dy / 20) * 20;
          }
          
          // Move elements
          this.actionStartData.initialCoords.forEach(c => {
            const obj = state.objects.find(o => o.id === c.id);
            if (obj && !obj.locked) {
              obj.x = c.x + snapDx;
              obj.y = c.y + snapDy;
            }
          });
          
          // Populate inspectors
          updatePropertiesPanel();
          break;
          
        case 'resize':
          this.performResize(canvasPt.x, canvasPt.y, e.shiftKey);
          updatePropertiesPanel();
          break;
          
        case 'rotate':
          this.performRotate(canvasPt.x, canvasPt.y, e.shiftKey);
          updatePropertiesPanel();
          break;
          
        case 'marquee':
          this.actionStartData.currX = canvasPt.x;
          this.actionStartData.currY = canvasPt.y;
          this.performMarqueeSelect();
          break;
      }
      
      this.draw();
    });

    window.addEventListener('mouseup', () => {
      if (this.activeAction === 'pan') {
        this.activeAction = null;
        this.actionStartData = null;
        this.canvas.style.cursor = isPanningSpace ? 'grab' : 'default';
        return;
      }
      
      if (isMouseDown) {
        isMouseDown = false;
        
        // Finalize object creation
        if (this.activeAction === 'create') {
          this.finalizeCreationAction();
        } else if (this.activeAction === 'move' || this.activeAction === 'resize' || this.activeAction === 'rotate') {
          state.pushHistory(); // Register action in undo stack
        }
        
        this.activeAction = null;
        this.actionStartData = null;
        this.alignmentGuides = [];
        this.draw();
        updateLayersPanel();
      }
    });

    // Zoom listener: Ctrl + Mouse Scroll
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      
      const zoomFactor = 1.1;
      let newZoom = state.zoom;
      
      // Relative zoom scale around mouse cursor location
      const rect = this.canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      
      // Point in canvas space before zoom change
      const canvasX = (mouseX - state.pan.x) / state.zoom;
      const canvasY = (mouseY - state.pan.y) / state.zoom;
      
      if (e.deltaY < 0) {
        // Zoom In
        newZoom = Math.min(10.0, state.zoom * zoomFactor);
      } else {
        // Zoom Out
        newZoom = Math.max(0.1, state.zoom / zoomFactor);
      }
      
      state.zoom = newZoom;
      // Adjust pan coordinates to align focus centered on mouse position
      state.pan.x = mouseX - canvasX * state.zoom;
      state.pan.y = mouseY - canvasY * state.zoom;
      
      const zoomPct = document.getElementById('zoom-percentage');
      if (zoomPct) zoomPct.textContent = `${Math.round(state.zoom * 100)}%`;
      
      this.draw();
    }, { passive: false });
  }

  updateCursor() {
    if (state.activeTool !== 'select') {
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  // --- ALIGNMENT SNAPPING COMPUTATIONS ---
  computeAlignmentSnapping(draggedId, x, y, w, h) {
    const guides = [];
    const threshold = 5;
    
    let snapX = x;
    let snapY = y;
    
    // Boundaries of dragged object
    const dl = x;
    const dcX = x + w / 2;
    const dr = x + w;
    const dt = y;
    const dcY = y + h / 2;
    const db = y + h;
    
    // Iterate other visible items to match lines
    state.objects.forEach(obj => {
      if (obj.id === draggedId || !obj.visible) return;
      
      const ol = obj.x;
      const ocX = obj.x + obj.width / 2;
      const or = obj.x + obj.width;
      const ot = obj.y;
      const ocY = obj.y + obj.height / 2;
      const ob = obj.y + obj.height;
      
      // Vertical alignments (Snap X coords)
      if (Math.abs(dl - ol) < threshold) {
        snapX = ol;
        guides.push({ x1: ol, y1: Math.min(dt, ot) - 50, x2: ol, y2: Math.max(db, ob) + 50 });
      } else if (Math.abs(dl - or) < threshold) {
        snapX = or;
        guides.push({ x1: or, y1: Math.min(dt, ot) - 50, x2: or, y2: Math.max(db, ob) + 50 });
      }
      
      if (Math.abs(dr - ol) < threshold) {
        snapX = ol - w;
        guides.push({ x1: ol, y1: Math.min(dt, ot) - 50, x2: ol, y2: Math.max(db, ob) + 50 });
      } else if (Math.abs(dr - or) < threshold) {
        snapX = or - w;
        guides.push({ x1: or, y1: Math.min(dt, ot) - 50, x2: or, y2: Math.max(db, ob) + 50 });
      }
      
      if (Math.abs(dcX - ocX) < threshold) {
        snapX = ocX - w / 2;
        guides.push({ x1: ocX, y1: Math.min(dt, ot) - 50, x2: ocX, y2: Math.max(db, ob) + 50 });
      }
      
      // Horizontal alignments (Snap Y coords)
      if (Math.abs(dt - ot) < threshold) {
        snapY = ot;
        guides.push({ x1: Math.min(dl, ol) - 50, y1: ot, x2: Math.max(dr, or) + 50, y2: ot });
      } else if (Math.abs(dt - ob) < threshold) {
        snapY = ob;
        guides.push({ x1: Math.min(dl, ol) - 50, y1: ob, x2: Math.max(dr, or) + 50, y2: ob });
      }
      
      if (Math.abs(db - ot) < threshold) {
        snapY = ot - h;
        guides.push({ x1: Math.min(dl, ol) - 50, y1: ot, x2: Math.max(dr, or) + 50, y2: ot });
      } else if (Math.abs(db - ob) < threshold) {
        snapY = ob - h;
        guides.push({ x1: Math.min(dl, ol) - 50, y1: ob, x2: Math.max(dr, or) + 50, y2: ob });
      }
      
      if (Math.abs(dcY - ocY) < threshold) {
        snapY = ocY - h / 2;
        guides.push({ x1: Math.min(dl, ol) - 50, y1: ocY, x2: Math.max(dr, or) + 50, y2: ocY });
      }
    });
    
    // Canvas centers snapping
    const canvasCenterX = state.canvasWidth / 2;
    const canvasCenterY = state.canvasHeight / 2;
    
    if (Math.abs(dcX - canvasCenterX) < threshold) {
      snapX = canvasCenterX - w / 2;
      guides.push({ x1: canvasCenterX, y1: 0, x2: canvasCenterX, y2: state.canvasHeight });
    }
    if (Math.abs(dcY - canvasCenterY) < threshold) {
      snapY = canvasCenterY - h / 2;
      guides.push({ x1: 0, y1: canvasCenterY, x2: state.canvasWidth, y2: canvasCenterY });
    }
    
    return { x: snapX, y: snapY, guides };
  }

  // --- GEOMETRIC RESIZING ---
  performResize(canvasX, canvasY, lockRatio) {
    const data = this.actionStartData;
    const obj = state.objects.find(o => o.id === data.object.id);
    if (!obj) return;
    
    const index = data.handleIndex;
    const angle = data.object.rotation;
    
    // Get pivot coordinates (fixed point opposite to dragging handle)
    let pivotCode = 4; // Default pivot: TL is opposite to BR
    switch (index) {
      case 0: pivotCode = 4; break; // Drag TL -> Pivot BR
      case 1: pivotCode = 5; break; // Drag TM -> Pivot BM (unrotated x-axis scales, bottom center is pivot)
      case 2: pivotCode = 6; break; // Drag TR -> Pivot BL
      case 3: pivotCode = 7; break; // Drag MR -> Pivot ML
      case 4: pivotCode = 0; break; // Drag BR -> Pivot TL
      case 5: pivotCode = 1; break; // Drag BM -> Pivot TM
      case 6: pivotCode = 2; break; // Drag BL -> Pivot TR
      case 7: pivotCode = 3; break; // Drag ML -> Pivot MR
    }
    
    // Original values
    const ox = data.object.x;
    const oy = data.object.y;
    const ow = data.object.width;
    const oh = data.object.height;
    const ocx = ox + ow/2;
    const ocy = oy + oh/2;
    
    // Find world pivot position
    let upx = ox, upy = oy;
    switch (pivotCode) {
      case 0: upx = ox; upy = oy; break; // TL
      case 1: upx = ox + ow/2; upy = oy; break; // TM
      case 2: upx = ox + ow; upy = oy; break; // TR
      case 3: upx = ox + ow; upy = oy + oh/2; break; // MR
      case 4: upx = ox + ow; upy = oy + oh; break; // BR
      case 5: upx = ox + ow/2; upy = oy + oh; break; // BM
      case 6: upx = ox; upy = oy + oh; break; // BL
      case 7: upx = ox; upy = oy + oh/2; break; // ML
    }
    
    const worldPivot = rotatePoint(upx, upy, ocx, ocy, angle);
    
    // Find mouse position relative to pivot, rotated back to local space
    const rad = (-angle * Math.PI) / 180;
    const dx = canvasX - worldPivot.x;
    const dy = canvasY - worldPivot.y;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    
    // Calculate new dimensions in local space
    let nw = ow, nh = oh;
    let localNl = ox, localNt = oy;
    
    // Determine target size depending on handle index
    switch (index) {
      case 4: // BR
        nw = lx; nh = ly;
        localNl = ox; localNt = oy;
        break;
      case 0: // TL
        nw = -lx; nh = -ly;
        localNl = ox + ow - nw; localNt = oy + oh - nh;
        break;
      case 2: // TR
        nw = lx; nh = -ly;
        localNl = ox; localNt = oy + oh - nh;
        break;
      case 6: // BL
        nw = -lx; nh = ly;
        localNl = ox + ow - nw; localNt = oy;
        break;
      case 3: // MR
        nw = lx; nh = oh;
        localNl = ox; localNt = oy;
        break;
      case 7: // ML
        nw = -lx; nh = oh;
        localNl = ox + ow - nw; localNt = oy;
        break;
      case 1: // TM
        nw = ow; nh = -ly;
        localNl = ox; localNt = oy + oh - nh;
        break;
      case 5: // BM
        nw = ow; nh = ly;
        localNl = ox; localNt = oy;
        break;
    }
    
    // Capping min dimensions
    const minSize = 5;
    if (nw < minSize) {
      if (index === 0 || index === 6 || index === 7) {
        localNl -= (minSize - nw);
      }
      nw = minSize;
    }
    if (nh < minSize) {
      if (index === 0 || index === 1 || index === 2) {
        localNt -= (minSize - nh);
      }
      nh = minSize;
    }
    
    // Aspect Ratio Lock (Shift key)
    if (lockRatio) {
      const origRatio = ow / oh;
      if (index === 0 || index === 2 || index === 4 || index === 6) { // Corners only
        if (nw / nh > origRatio) {
          nh = nw / origRatio;
          if (index === 0 || index === 2) {
            localNt = oy + oh - nh;
          }
        } else {
          nw = nh * origRatio;
          if (index === 0 || index === 6) {
            localNl = ox + ow - nw;
          }
        }
      }
    }
    
    // Calculate new local center
    const newLocalCx = localNl + nw/2;
    const newLocalCy = localNt + nh/2;
    
    // Rotate center back about pivot to place in world coordinates
    const unrotatedPivotX = (index === 4 || index === 3 || index === 5) ? ox : ox + ow; // depending on pivot position
    // Simple way is rotating from localPivot to worldPivot
    let localPivotX = ox, localPivotY = oy;
    switch (pivotCode) {
      case 0: localPivotX = ox; localPivotY = oy; break;
      case 1: localPivotX = ox + ow/2; localPivotY = oy; break;
      case 2: localPivotX = ox + ow; localPivotY = oy; break;
      case 3: localPivotX = ox + ow; localPivotY = oy + oh/2; break;
      case 4: localPivotX = ox + ow; localPivotY = oy + oh; break;
      case 5: localPivotX = ox + ow/2; localPivotY = oy + oh; break;
      case 6: localPivotX = ox; localPivotY = oy + oh; break;
      case 7: localPivotX = ox; localPivotY = oy + oh/2; break;
    }
    
    const worldCx = rotatePoint(newLocalCx, newLocalCy, localPivotX, localPivotY, angle).x + (worldPivot.x - worldPivot.x); // Offset delta
    const actualWorldCenter = rotatePoint(newLocalCx, newLocalCy, localPivotX, localPivotY, angle);
    
    // Calculate final layout coordinates
    obj.x = actualWorldCenter.x - nw / 2;
    obj.y = actualWorldCenter.y - nh / 2;
    obj.width = nw;
    obj.height = nh;
  }

  // --- ROTATION ---
  performRotate(canvasX, canvasY, snapAngle) {
    const data = this.actionStartData;
    const obj = state.objects.find(o => o.id === data.object.id);
    if (!obj) return;
    
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    
    // Calculate delta angle from center vector
    const dx = canvasX - cx;
    const dy = canvasY - cy;
    let angleRad = Math.atan2(dy, dx);
    
    // Offset by +90deg (so angle zero is straight upwards rotation stem)
    let angleDeg = (angleRad * 180) / Math.PI - 90;
    
    if (snapAngle) { // Hold shift: snap rotation in 15-degree steps
      angleDeg = Math.round(angleDeg / 15) * 15;
    }
    
    obj.rotation = (angleDeg + 360) % 360;
  }

  // --- MARQUEE MULTI-SELECT ---
  performMarqueeSelect() {
    const startX = Math.min(this.actionStartData.x, this.actionStartData.currX);
    const startY = Math.min(this.actionStartData.y, this.actionStartData.currY);
    const endX = Math.max(this.actionStartData.x, this.actionStartData.currX);
    const endY = Math.max(this.actionStartData.y, this.actionStartData.currY);
    
    const newlySelected = [];
    state.objects.forEach(obj => {
      if (!obj.visible) return;
      
      const cx = obj.x + obj.width/2;
      const cy = obj.y + obj.height/2;
      
      // Select items if center falls inside selector rectangle
      if (cx >= startX && cx <= endX && cy >= startY && cy <= endY) {
        newlySelected.push(obj.id);
      }
    });
    
    state.selectedIds = newlySelected;
    updatePropertiesPanel();
    updateLayersPanel();
  }

  // --- OBJECT CREATION HANDLERS ---
  startCreationAction(x, y) {
    this.activeAction = 'create';
    let snappedX = x;
    let snappedY = y;
    
    if (state.snapToGrid) {
      snappedX = Math.round(x / 20) * 20;
      snappedY = Math.round(y / 20) * 20;
    }
    
    this.actionStartData = {
      startX: snappedX,
      startY: snappedY,
      tempObject: null
    };
    
    const id = generateId();
    let name = '';
    
    // Construct element base parameters
    const baseObj = {
      id,
      x: snappedX,
      y: snappedY,
      width: 0,
      height: 0,
      rotation: 0,
      opacity: state.toolSettings.opacity,
      fillType: state.toolSettings.fillType,
      fillColor: state.toolSettings.fillColor,
      fillColor2: state.toolSettings.fillColor2,
      gradientAngle: state.toolSettings.gradientAngle,
      strokeColor: state.toolSettings.strokeColor,
      strokeWidth: state.toolSettings.strokeWidth,
      visible: true,
      locked: false
    };
    
    switch (state.activeTool) {
      case 'rect':
        baseObj.type = 'rect';
        baseObj.borderRadius = state.toolSettings.borderRadius;
        name = 'Rectangle';
        break;
      case 'circle':
        baseObj.type = 'circle';
        name = 'Circle';
        break;
      case 'triangle':
        baseObj.type = 'triangle';
        name = 'Triangle';
        break;
      case 'line':
        baseObj.type = 'line';
        name = 'Line';
        break;
      case 'text':
        baseObj.type = 'text';
        baseObj.text = 'Double click to edit';
        baseObj.fontFamily = state.toolSettings.fontFamily;
        baseObj.fontSize = state.toolSettings.fontSize;
        baseObj.bold = state.toolSettings.bold;
        baseObj.italic = state.toolSettings.italic;
        baseObj.underline = state.toolSettings.underline;
        baseObj.width = 150;
        baseObj.height = 36;
        name = 'Text Box';
        break;
        
      case 'pencil':
      case 'brush':
        baseObj.type = 'path';
        baseObj.points = [{ rx: 0, ry: 0 }];
        baseObj.fillType = 'none'; // Stroke only by default
        baseObj.strokeWidth = state.activeTool === 'pencil' ? 2 : 8;
        name = state.activeTool === 'pencil' ? 'Pencil Draw' : 'Brush Paint';
        // Keep absolute coordinates in start data
        this.actionStartData.rawPoints = [{ x, y }];
        break;
    }
    
    // Determine layer name iteration index
    const count = state.objects.filter(o => o.type === baseObj.type).length + 1;
    baseObj.name = `${name} ${count}`;
    
    this.actionStartData.tempObject = baseObj;
    state.objects.push(baseObj);
    state.selectedIds = [id];
  }

  updateCreationAction(x, y, lockRatio) {
    const data = this.actionStartData;
    const obj = data.tempObject;
    if (!obj) return;
    
    let endX = x;
    let endY = y;
    
    if (state.snapToGrid) {
      endX = Math.round(x / 20) * 20;
      endY = Math.round(y / 20) * 20;
    }
    
    if (obj.type === 'path') {
      // Add points to drawing path array
      data.rawPoints.push({ x, y });
      
      // Recalculate bounding box for path drawing
      let minX = Infinity, minY = Infinity;
      let maxX = -Infinity, maxY = -Infinity;
      
      data.rawPoints.forEach(p => {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      });
      
      obj.x = minX;
      obj.y = minY;
      obj.width = Math.max(5, maxX - minX);
      obj.height = Math.max(5, maxY - minY);
      
      // Calculate normalized relative coordinates
      obj.points = data.rawPoints.map(p => ({
        rx: (p.x - minX) / obj.width,
        ry: (p.y - minY) / obj.height
      }));
      return;
    }
    
    // Normal shape dimensions
    let w = endX - data.startX;
    let h = endY - data.startY;
    
    if (lockRatio && obj.type !== 'line') {
      const minSz = Math.min(Math.abs(w), Math.abs(h));
      w = w < 0 ? -minSz : minSz;
      h = h < 0 ? -minSz : minSz;
    }
    
    // Supports negative drawing sizes (dragging upwards or left)
    if (w < 0) {
      obj.x = data.startX + w;
      obj.width = Math.abs(w);
    } else {
      obj.x = data.startX;
      obj.width = w;
    }
    
    if (h < 0) {
      obj.y = data.startY + h;
      obj.height = Math.abs(h);
    } else {
      obj.y = data.startY;
      obj.height = h;
    }
  }

  finalizeCreationAction() {
    const data = this.actionStartData;
    const obj = data.tempObject;
    if (!obj) return;
    
    // Discard empty shapes
    if (obj.type !== 'text' && obj.width < 5 && obj.height < 5 && (!obj.points || obj.points.length < 2)) {
      state.objects = state.objects.filter(o => o.id !== obj.id);
      state.selectedIds = [];
    } else {
      // Revert to Pointer select tool after drawing shape or path
      state.activeTool = 'select';
      
      // Toggle CSS class states
      document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
      const selectBtn = document.getElementById('tool-select');
      if (selectBtn) selectBtn.classList.add('active');
      this.updateCursor();
      
      // Direct text editing setup on canvas
      if (obj.type === 'text') {
        setTimeout(() => {
          this.triggerTextEditor(obj);
        }, 100);
      }
      
      state.pushHistory();
      showToast('Created ' + obj.name);
    }
    
    updatePropertiesPanel();
    updateLayersPanel();
  }

  // Double click overlay texteditor (Figma style inline text writing)
  triggerTextEditor(obj) {
    if (obj.type !== 'text') return;
    
    // Remove existing overlays
    const oldOverlay = document.getElementById('canvas-text-editor-overlay');
    if (oldOverlay) oldOverlay.remove();
    
    const textarea = document.createElement('textarea');
    textarea.id = 'canvas-text-editor-overlay';
    textarea.value = obj.text;
    
    // Position styling in screen coordinate space
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    
    // Center point translation
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    
    // Translate canvas model space coordinates into world screen pixel coordinate space
    const screenCx = rect.left + state.pan.x + cx * state.zoom;
    const screenCy = rect.top + state.pan.y + cy * state.zoom;
    
    // Map text box coordinates to screen
    const screenX = rect.left + state.pan.x + obj.x * state.zoom;
    const screenY = rect.top + state.pan.y + obj.y * state.zoom;
    const screenW = obj.width * state.zoom;
    const screenH = obj.height * state.zoom;
    
    // Inline style mirroring
    textarea.style.position = 'fixed';
    textarea.style.left = `${screenX}px`;
    textarea.style.top = `${screenY}px`;
    textarea.style.width = `${Math.max(150, screenW)}px`;
    textarea.style.height = `${Math.max(50, screenH)}px`;
    
    // Match typography specs
    textarea.style.fontFamily = `"${obj.fontFamily}"`;
    textarea.style.fontSize = `${obj.fontSize * state.zoom}px`;
    textarea.style.fontWeight = obj.bold ? 'bold' : 'normal';
    textarea.style.fontStyle = obj.italic ? 'italic' : 'normal';
    textarea.style.textDecoration = obj.underline ? 'underline' : 'none';
    textarea.style.color = obj.fillColor;
    
    textarea.style.transformOrigin = '0 0';
    textarea.style.transform = `rotate(${obj.rotation}deg)`;
    
    textarea.style.zIndex = '50000';
    textarea.style.border = '2px solid var(--primary)';
    textarea.style.borderRadius = '4px';
    textarea.style.background = 'var(--bg-panel)';
    textarea.style.outline = 'none';
    textarea.style.resize = 'both';
    textarea.style.boxShadow = '0 4px 20px rgba(0,0,0,0.4)';
    textarea.style.overflow = 'hidden';
    
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    
    const saveAndClose = () => {
      if (textarea.parentNode) {
        const value = textarea.value.trim();
        if (value === '') {
          // Delete empty text nodes
          state.objects = state.objects.filter(o => o.id !== obj.id);
          state.selectedIds = [];
          showToast('Discarded empty text');
        } else {
          obj.text = value;
          
          // Re-measure bounding size based on font measurements
          this.ctx.save();
          let fontStyle = '';
          if (obj.italic) fontStyle += 'italic ';
          if (obj.bold) fontStyle += 'bold ';
          this.ctx.font = `${fontStyle}${obj.fontSize}px "${obj.fontFamily}"`;
          
          const lines = value.split('\n');
          let maxW = 0;
          lines.forEach(line => {
            const w = this.ctx.measureText(line).width;
            if (w > maxW) maxW = w;
          });
          
          obj.width = Math.max(50, maxW + 10);
          obj.height = lines.length * (obj.fontSize * 1.25);
          this.ctx.restore();
          
          state.pushHistory();
        }
        
        textarea.remove();
        this.draw();
        updatePropertiesPanel();
        updateLayersPanel();
      }
    };
    
    textarea.addEventListener('blur', saveAndClose);
    textarea.addEventListener('keydown', (e) => {
      // Enter submits text editor, Shift+Enter breaks lines
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        saveAndClose();
      }
      if (e.key === 'Escape') {
        textarea.remove();
        this.draw();
      }
    });
  }
}

// Initialize engine after loading files
let engine;
document.addEventListener('DOMContentLoaded', () => {
  engine = new CanvasEngine('paint-canvas');
  
  // Try loading autosave state
  const lastProject = localStorage.getItem('pixelcraft_autosave');
  if (lastProject) {
    state.deserialize(lastProject);
    engine.initCanvasSize();
    engine.draw();
    updatePropertiesPanel();
    updateLayersPanel();
    showToast('Restored autosaved design', 'success');
  } else {
    // Generate default template rectangle
    createNewCanvas(800, 600, '#ffffff');
  }
  
  // Custom double-click to edit text handler
  document.getElementById('paint-canvas').addEventListener('dblclick', (e) => {
    if (state.activeTool === 'select' && state.selectedIds.length === 1) {
      const canvasPt = engine.screenToCanvasCoords(e.clientX, e.clientY);
      const hit = engine.detectHit(canvasPt.x, canvasPt.y);
      if (hit.type === 'object' && hit.object.type === 'text') {
        engine.triggerTextEditor(hit.object);
      }
    }
  });

  // Layer reordering via keyboard nudge keys
  window.addEventListener('keydown', handleGlobalKeyEvents);
});

// --- EDITING FEATURES & KEYBOARD BINDINGS ---
function handleGlobalKeyEvents(e) {
  // Prevent key actions in text areas or text fields
  if (document.activeElement.tagName === 'INPUT' || 
      document.activeElement.tagName === 'TEXTAREA' || 
      document.activeElement.contentEditable === 'true') {
    return;
  }
  
  const step = e.shiftKey ? 10 : 1; // Shift nudges coordinates by 10px instead of 1px
  
  if (e.ctrlKey || e.metaKey) {
    switch (e.key.toLowerCase()) {
      case 'z':
        e.preventDefault();
        state.undo();
        engine.draw();
        updatePropertiesPanel();
        updateLayersPanel();
        showToast('Undo action');
        break;
      case 'y':
        e.preventDefault();
        state.redo();
        engine.draw();
        updatePropertiesPanel();
        updateLayersPanel();
        showToast('Redo action');
        break;
      case 'c':
        e.preventDefault();
        copySelectedObjects();
        break;
      case 'v':
        e.preventDefault();
        pasteCopiedObjects();
        break;
      case 'd':
        e.preventDefault();
        duplicateSelectedObjects();
        break;
      case 'a':
        e.preventDefault();
        // Select all visible shapes
        state.selectedIds = state.objects.filter(o => o.visible).map(o => o.id);
        engine.draw();
        updatePropertiesPanel();
        updateLayersPanel();
        break;
      case '=':
      case '+':
        e.preventDefault();
        zoomAdjust(0.1);
        break;
      case '-':
        e.preventDefault();
        zoomAdjust(-0.1);
        break;
    }
  } else {
    // Standard keys
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        deleteSelectedObjects();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        nudgeSelected(-step, 0);
        break;
      case 'ArrowRight':
        e.preventDefault();
        nudgeSelected(step, 0);
        break;
      case 'ArrowUp':
        e.preventDefault();
        nudgeSelected(0, -step);
        break;
      case 'ArrowDown':
        e.preventDefault();
        nudgeSelected(0, step);
        break;
        
      // Quick tool shortcuts
      case 'v':
      case 'V':
        selectTool('select');
        break;
      case 'p':
      case 'P':
        selectTool('pencil');
        break;
      case 'b':
      case 'B':
        selectTool('brush');
        break;
      case 'e':
      case 'E':
        selectTool('eraser');
        break;
      case 'r':
      case 'R':
        selectTool('rect');
        break;
      case 'o':
      case 'O':
        selectTool('circle');
        break;
      case 't':
      case 'T':
        selectTool('triangle');
        break;
      case 'l':
      case 'L':
        selectTool('line');
        break;
      case 'x':
      case 'X':
        selectTool('text');
        break;
      case 'i':
      case 'I':
        document.getElementById('image-uploader').click();
        break;
    }
  }
}

function nudgeSelected(dx, dy) {
  if (state.selectedIds.length === 0) return;
  state.selectedIds.forEach(id => {
    const obj = state.objects.find(o => o.id === id);
    if (obj && !obj.locked) {
      obj.x += dx;
      obj.y += dy;
    }
  });
  state.pushHistory();
  engine.draw();
  updatePropertiesPanel();
}

function deleteSelectedObjects() {
  if (state.selectedIds.length === 0) return;
  state.objects = state.objects.filter(o => !state.selectedIds.includes(o.id));
  showToast(`Deleted ${state.selectedIds.length} item(s)`);
  state.selectedIds = [];
  state.pushHistory();
  engine.draw();
  updatePropertiesPanel();
  updateLayersPanel();
}

function copySelectedObjects() {
  if (state.selectedIds.length === 0) return;
  
  // Fetch details of selected objects
  const list = state.selectedIds.map(id => state.objects.find(o => o.id === id)).filter(Boolean);
  state.clipboard = JSON.stringify(list);
  showToast('Copied elements');
}

function pasteCopiedObjects() {
  if (!state.clipboard) return;
  
  try {
    const list = JSON.parse(state.clipboard);
    const newIds = [];
    
    list.forEach(o => {
      const clone = { ...o };
      clone.id = generateId();
      clone.x += 20; // Offset copy
      clone.y += 20;
      clone.name = clone.name + ' Copy';
      
      // Keep reference elements
      if (clone._imgElement) delete clone._imgElement;
      
      state.objects.push(clone);
      newIds.push(clone.id);
    });
    
    state.selectedIds = newIds;
    state.pushHistory();
    engine.draw();
    updatePropertiesPanel();
    updateLayersPanel();
    showToast(`Pasted ${list.length} item(s)`);
  } catch(e) {
    showToast('Failed to paste from clipboard', 'error');
  }
}

function duplicateSelectedObjects() {
  if (state.selectedIds.length === 0) return;
  
  const newIds = [];
  state.selectedIds.forEach(id => {
    const obj = state.objects.find(o => o.id === id);
    if (obj) {
      const clone = JSON.parse(JSON.stringify(obj));
      clone.id = generateId();
      clone.x += 20;
      clone.y += 20;
      clone.name = clone.name + ' Duplicate';
      state.objects.push(clone);
      newIds.push(clone.id);
    }
  });
  
  state.selectedIds = newIds;
  state.pushHistory();
  engine.draw();
  updatePropertiesPanel();
  updateLayersPanel();
  showToast('Duplicated selection');
}

// --- ZOOM CONTROLS ---
function zoomAdjust(delta) {
  const oldZoom = state.zoom;
  state.zoom = Math.max(0.1, Math.min(10.0, state.zoom + delta));
  
  // Shift pan relative to viewport center to make zoom visual focus center
  const vcX = state.canvasWidth / 2;
  const vcY = state.canvasHeight / 2;
  
  state.pan.x = vcX - ((vcX - state.pan.x) / oldZoom) * state.zoom;
  state.pan.y = vcY - ((vcY - state.pan.y) / oldZoom) * state.zoom;
  
  const zoomPct = document.getElementById('zoom-percentage');
  if (zoomPct) zoomPct.textContent = `${Math.round(state.zoom * 100)}%`;
  
  engine.draw();
}

function zoomReset() {
  state.zoom = 1.0;
  state.pan = { x: 0, y: 0 };
  const zoomPct = document.getElementById('zoom-percentage');
  if (zoomPct) zoomPct.textContent = `100%`;
  engine.draw();
}

// --- CREATOR SETTINGS ---
function createNewCanvas(w, h, bg) {
  state.canvasWidth = w;
  state.canvasHeight = h;
  state.canvasBg = bg;
  state.objects = [];
  state.selectedIds = [];
  state.undoStack = [];
  state.redoStack = [];
  
  zoomReset();
  engine.initCanvasSize();
  engine.draw();
  
  updatePropertiesPanel();
  updateLayersPanel();
  state.updateUndoRedoButtons();
}

// --- SIDEBAR TAB CONTROLLERS ---
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    
    btn.classList.add('active');
    const panelId = `panel-${btn.dataset.tab}`;
    const targetPanel = document.getElementById(panelId);
    if (targetPanel) targetPanel.classList.add('active');
  });
});

// --- SELECT TOOL & INTERACTION SIDEBARS ---
function selectTool(toolName) {
  state.activeTool = toolName;
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.dataset.tool === toolName) btn.classList.add('active');
  });
  engine.updateCursor();
}

// Bind left toolbar clicks
document.querySelectorAll('.tool-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tool = btn.dataset.tool;
    if (tool) selectTool(tool);
  });
});

// --- PROPERTIES INSPECTOR BINDINGS ---
function updatePropertiesPanel() {
  const canvasProps = document.getElementById('section-canvas-props');
  const elemProps = document.getElementById('section-element-props');
  const multiProps = document.getElementById('section-multi-props');
  
  const deleteBtn = document.getElementById('btn-delete');
  const dupBtn = document.getElementById('btn-duplicate');
  
  if (state.selectedIds.length === 0) {
    // Display Canvas base configs
    canvasProps.style.display = 'flex';
    elemProps.style.display = 'none';
    multiProps.style.display = 'none';
    
    if (deleteBtn) deleteBtn.disabled = true;
    if (dupBtn) dupBtn.disabled = true;
    
    // Set UI values
    document.getElementById('canvas-width').value = state.canvasWidth;
    document.getElementById('canvas-height').value = state.canvasHeight;
    document.getElementById('canvas-bg').value = state.canvasBg;
    document.getElementById('canvas-bg-hex').value = state.canvasBg;
  } 
  else if (state.selectedIds.length > 1) {
    // Group properties
    canvasProps.style.display = 'none';
    elemProps.style.display = 'none';
    multiProps.style.display = 'flex';
    
    document.getElementById('multi-count').textContent = `${state.selectedIds.length} objects selected`;
    
    if (deleteBtn) deleteBtn.disabled = false;
    if (dupBtn) dupBtn.disabled = false;
  } 
  else {
    // Single item property bindings
    canvasProps.style.display = 'none';
    elemProps.style.display = 'flex';
    multiProps.style.display = 'none';
    
    if (deleteBtn) deleteBtn.disabled = false;
    if (dupBtn) dupBtn.disabled = false;
    
    const obj = state.objects.find(o => o.id === state.selectedIds[0]);
    if (!obj) return;
    
    // Binds coordinates and geometry
    document.getElementById('elem-x').value = Math.round(obj.x);
    document.getElementById('elem-y').value = Math.round(obj.y);
    document.getElementById('elem-w').value = Math.round(obj.width);
    document.getElementById('elem-h').value = Math.round(obj.height);
    document.getElementById('elem-rotation').value = Math.round(obj.rotation);
    document.getElementById('elem-opacity').value = obj.opacity;
    
    // Toggle corner radius (only for rectangles)
    const radiusGroup = document.getElementById('group-rect-radius');
    if (obj.type === 'rect') {
      radiusGroup.style.display = 'flex';
      document.getElementById('elem-radius').value = obj.borderRadius || 0;
    } else {
      radiusGroup.style.display = 'none';
    }
    
    // Set Fill type
    const fillTypeSelect = document.getElementById('elem-fill-type');
    fillTypeSelect.value = obj.fillType;
    
    const solidFillGroup = document.getElementById('fill-solid-controls');
    const gradFillGroup = document.getElementById('fill-gradient-controls');
    
    if (obj.fillType === 'solid') {
      solidFillGroup.style.display = 'flex';
      gradFillGroup.style.display = 'none';
      document.getElementById('elem-fill-color').value = obj.fillColor;
      document.getElementById('elem-fill-color-hex').value = obj.fillColor;
    } else if (obj.fillType === 'gradient') {
      solidFillGroup.style.display = 'none';
      gradFillGroup.style.display = 'block';
      document.getElementById('elem-fill-grad1').value = obj.fillColor || '#6366f1';
      document.getElementById('elem-fill-grad2').value = obj.fillColor2 || '#8b5cf6';
      document.getElementById('elem-fill-grad-angle').value = obj.gradientAngle || 90;
    } else {
      solidFillGroup.style.display = 'none';
      gradFillGroup.style.display = 'none';
    }
    
    // Stroke bindings
    document.getElementById('elem-stroke-color').value = obj.strokeColor;
    document.getElementById('elem-stroke-color-hex').value = obj.strokeColor;
    document.getElementById('elem-stroke-width').value = obj.strokeWidth;
    
    // Typography properties
    const textPropsSec = document.getElementById('section-text-props');
    if (obj.type === 'text') {
      textPropsSec.style.display = 'block';
      document.getElementById('elem-text-content').value = obj.text;
      document.getElementById('elem-font-family').value = obj.fontFamily;
      document.getElementById('elem-font-size').value = obj.fontSize;
      
      setToggleBtnActive('btn-text-bold', obj.bold);
      setToggleBtnActive('btn-text-italic', obj.italic);
      setToggleBtnActive('btn-text-underline', obj.underline);
    } else {
      textPropsSec.style.display = 'none';
    }
    
    // Image Action buttons
    const imgPropsSec = document.getElementById('section-image-props');
    if (obj.type === 'image') {
      imgPropsSec.style.display = 'block';
    } else {
      imgPropsSec.style.display = 'none';
    }
  }
}

function setToggleBtnActive(id, isActive) {
  const btn = document.getElementById(id);
  if (btn) {
    if (isActive) btn.classList.add('active');
    else btn.classList.remove('active');
  }
}

// Bind Property inputs changes to update canvas state
const registerPropertyEvent = (elementId, callback) => {
  const el = document.getElementById(elementId);
  if (el) el.addEventListener('input', (e) => {
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj) {
        callback(obj, e.target.value);
        engine.draw();
      }
    }
  });
};

const registerCanvasPropEvent = (elementId, propName, isNumeric) => {
  const el = document.getElementById(elementId);
  if (el) el.addEventListener('input', (e) => {
    let val = e.target.value;
    if (isNumeric) {
      val = Math.max(100, Math.min(4000, parseInt(val) || 100));
    }
    state[propName] = val;
    engine.initCanvasSize();
    engine.draw();
  });
};

// Canvas Properties binding
registerCanvasPropEvent('canvas-width', 'canvasWidth', true);
registerCanvasPropEvent('canvas-height', 'canvasHeight', true);

const canvasBgPicker = document.getElementById('canvas-bg');
const canvasBgHex = document.getElementById('canvas-bg-hex');
if (canvasBgPicker && canvasBgHex) {
  canvasBgPicker.addEventListener('input', (e) => {
    state.canvasBg = e.target.value;
    canvasBgHex.value = e.target.value;
    engine.draw();
  });
  canvasBgHex.addEventListener('input', (e) => {
    let color = e.target.value;
    if (/^#[0-9A-F]{6}$/i.test(color)) {
      state.canvasBg = color;
      canvasBgPicker.value = color;
      engine.draw();
    }
  });
}

// Element Properties binding
registerPropertyEvent('elem-x', (obj, val) => obj.x = parseFloat(val) || 0);
registerPropertyEvent('elem-y', (obj, val) => obj.y = parseFloat(val) || 0);
registerPropertyEvent('elem-w', (obj, val) => obj.width = Math.max(5, parseFloat(val) || 5));
registerPropertyEvent('elem-h', (obj, val) => obj.height = Math.max(5, parseFloat(val) || 5));
registerPropertyEvent('elem-rotation', (obj, val) => obj.rotation = (parseFloat(val) || 0 + 360) % 360);
registerPropertyEvent('elem-opacity', (obj, val) => obj.opacity = parseInt(val));
registerPropertyEvent('elem-radius', (obj, val) => obj.borderRadius = parseInt(val));

// Fill type changes
const fillTypeSelect = document.getElementById('elem-fill-type');
if (fillTypeSelect) {
  fillTypeSelect.addEventListener('change', (e) => {
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj) {
        obj.fillType = e.target.value;
        state.pushHistory();
        updatePropertiesPanel();
        engine.draw();
      }
    }
  });
}

// Solid Color Pickers
const elemFillColor = document.getElementById('elem-fill-color');
const elemFillColorHex = document.getElementById('elem-fill-color-hex');
if (elemFillColor && elemFillColorHex) {
  elemFillColor.addEventListener('input', (e) => {
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj) {
        obj.fillColor = e.target.value;
        elemFillColorHex.value = e.target.value;
        engine.draw();
      }
    }
  });
  elemFillColorHex.addEventListener('input', (e) => {
    const val = e.target.value;
    if (/^#[0-9A-F]{6}$/i.test(val) && state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj) {
        obj.fillColor = val;
        elemFillColor.value = val;
        engine.draw();
      }
    }
  });
}

// Gradient controls
registerPropertyEvent('elem-fill-grad1', (obj, val) => obj.fillColor = val);
registerPropertyEvent('elem-fill-grad2', (obj, val) => obj.fillColor2 = val);
registerPropertyEvent('elem-fill-grad-angle', (obj, val) => obj.gradientAngle = parseInt(val));

// Stroke Color Hex bindings
const strokeColor = document.getElementById('elem-stroke-color');
const strokeColorHex = document.getElementById('elem-stroke-color-hex');
if (strokeColor && strokeColorHex) {
  strokeColor.addEventListener('input', (e) => {
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj) {
        obj.strokeColor = e.target.value;
        strokeColorHex.value = e.target.value;
        engine.draw();
      }
    }
  });
  strokeColorHex.addEventListener('input', (e) => {
    const val = e.target.value;
    if (/^#[0-9A-F]{6}$/i.test(val) && state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj) {
        obj.strokeColor = val;
        strokeColor.value = val;
        engine.draw();
      }
    }
  });
}
registerPropertyEvent('elem-stroke-width', (obj, val) => obj.strokeWidth = parseInt(val));

// Typography modifications
registerPropertyEvent('elem-font-family', (obj, val) => obj.fontFamily = val);
registerPropertyEvent('elem-font-size', (obj, val) => {
  obj.fontSize = parseInt(val) || 12;
  // Auto-resize bound width and height
  const lines = (obj.text || '').split('\n');
  obj.height = lines.length * (obj.fontSize * 1.25);
});
registerPropertyEvent('elem-text-content', (obj, val) => {
  obj.text = val;
  const lines = val.split('\n');
  obj.height = lines.length * (obj.fontSize * 1.25);
});

// Setup bold, italic, underline toggle hooks
const bindFontDecoration = (btnId, propName) => {
  const btn = document.getElementById(btnId);
  if (btn) btn.addEventListener('click', () => {
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj && obj.type === 'text') {
        obj[propName] = !obj[propName];
        state.pushHistory();
        updatePropertiesPanel();
        engine.draw();
      }
    }
  });
};
bindFontDecoration('btn-text-bold', 'bold');
bindFontDecoration('btn-text-italic', 'italic');
bindFontDecoration('btn-text-underline', 'underline');

// Reset Image scale
const imgResetBtn = document.getElementById('btn-image-reset');
if (imgResetBtn) {
  imgResetBtn.addEventListener('click', () => {
    if (state.selectedIds.length === 1) {
      const obj = state.objects.find(o => o.id === state.selectedIds[0]);
      if (obj && obj.type === 'image' && obj._imgElement) {
        const img = obj._imgElement;
        // Keep original ratio width base
        obj.height = obj.width / (img.naturalWidth / img.naturalHeight);
        state.pushHistory();
        engine.draw();
        updatePropertiesPanel();
      }
    }
  });
}

// Preset Sizes selectors
const presetSelect = document.getElementById('canvas-preset');
if (presetSelect) {
  presetSelect.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'custom') return;
    
    let w = 800, h = 600;
    switch(val) {
      case 'instagram-post': w = 1080; h = 1080; break;
      case 'instagram-story': w = 1080; h = 1920; break;
      case 'youtube-thumbnail': w = 1280; h = 720; break;
      case 'facebook-cover': w = 820; h = 312; break;
      case 'presentation': w = 1920; h = 1080; break;
      case 'a4': w = 794; h = 1123; break;
    }
    
    state.canvasWidth = w;
    state.canvasHeight = h;
    document.getElementById('canvas-width').value = w;
    document.getElementById('canvas-height').value = h;
    
    engine.initCanvasSize();
    engine.draw();
    state.pushHistory();
    showToast('Changed preset layout');
  });
}

// Alignment tools (Bonus Feature)
const handleAlignmentClick = (alignType) => {
  if (state.selectedIds.length < 2) return;
  
  const bounds = engine.getMultiSelectionBounds();
  
  state.selectedIds.forEach(id => {
    const obj = state.objects.find(o => o.id === id);
    if (!obj || obj.locked) return;
    
    switch(alignType) {
      case 'left':
        obj.x = bounds.x;
        break;
      case 'center':
        obj.x = bounds.x + (bounds.width - obj.width) / 2;
        break;
      case 'right':
        obj.x = bounds.x + bounds.width - obj.width;
        break;
      case 'top':
        obj.y = bounds.y;
        break;
      case 'middle':
        obj.y = bounds.y + (bounds.height - obj.height) / 2;
        break;
      case 'bottom':
        obj.y = bounds.y + bounds.height - obj.height;
        break;
    }
  });
  
  state.pushHistory();
  engine.draw();
  showToast(`Aligned selection to ${alignType}`);
};

document.getElementById('btn-align-left').addEventListener('click', () => handleAlignmentClick('left'));
document.getElementById('btn-align-center').addEventListener('click', () => handleAlignmentClick('center'));
document.getElementById('btn-align-right').addEventListener('click', () => handleAlignmentClick('right'));
document.getElementById('btn-align-top').addEventListener('click', () => handleAlignmentClick('top'));
document.getElementById('btn-align-middle').addEventListener('click', () => handleAlignmentClick('middle'));
document.getElementById('btn-align-bottom').addEventListener('click', () => handleAlignmentClick('bottom'));
document.getElementById('btn-group-delete').addEventListener('click', deleteSelectedObjects);

// --- LAYERS PANEL DRAWING & REORDERING ---
function updateLayersPanel() {
  const container = document.getElementById('layers-list');
  if (!container) return;
  
  if (state.objects.length === 0) {
    container.innerHTML = '<div class="layers-empty">No layers yet. Start drawing!</div>';
    return;
  }
  
  // Render list: top-most elements first (which is the last elements in state.objects list)
  let html = '';
  for (let i = state.objects.length - 1; i >= 0; i--) {
    const obj = state.objects[i];
    const isSelected = state.selectedIds.includes(obj.id);
    
    let typeIcon = '';
    switch(obj.type) {
      case 'rect':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>`;
        break;
      case 'circle':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle></svg>`;
        break;
      case 'triangle':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 20L12 4L21 20H3Z"></path></svg>`;
        break;
      case 'line':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="19" x2="19" y2="5"></line></svg>`;
        break;
      case 'text':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 7 4 4 20 4 20 7"></polyline><line x1="12" y1="4" x2="12" y2="20"></line></svg>`;
        break;
      case 'image':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;
        break;
      case 'path':
        typeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`;
        break;
    }
    
    const eyeIcon = obj.visible ? 
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>` :
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
    
    html += `
      <div class="layer-item ${isSelected ? 'selected' : ''}" data-id="${obj.id}">
        <button class="layer-visible-toggle ${!obj.visible ? 'hidden-layer' : ''}" title="Show/Hide Layer" onclick="event.stopPropagation(); toggleLayerVisibility('${obj.id}')">
          ${eyeIcon}
        </button>
        <div class="layer-thumbnail">
          ${typeIcon}
        </div>
        <span class="layer-name" ondblclick="event.stopPropagation(); startLayerRenaming(this, '${obj.id}')">
          ${obj.name}
        </span>
        <button class="layer-delete-btn" title="Delete Layer" onclick="event.stopPropagation(); deleteLayer('${obj.id}')">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    `;
  }
  
  container.innerHTML = html;
  
  // Bind layer click listeners for selection
  container.querySelectorAll('.layer-item').forEach(row => {
    row.addEventListener('click', (e) => {
      const id = row.dataset.id;
      if (e.shiftKey) {
        if (state.selectedIds.includes(id)) {
          state.selectedIds = state.selectedIds.filter(val => val !== id);
        } else {
          state.selectedIds.push(id);
        }
      } else {
        state.selectedIds = [id];
      }
      engine.draw();
      updatePropertiesPanel();
      updateLayersPanel();
    });
  });
}

// Layer actions exposure globally
window.toggleLayerVisibility = (id) => {
  const obj = state.objects.find(o => o.id === id);
  if (obj) {
    obj.visible = !obj.visible;
    // Clear selection if layer is hidden
    if (!obj.visible) state.selectedIds = state.selectedIds.filter(val => val !== id);
    state.pushHistory();
    engine.draw();
    updatePropertiesPanel();
    updateLayersPanel();
  }
};

window.deleteLayer = (id) => {
  state.objects = state.objects.filter(o => o.id !== id);
  state.selectedIds = state.selectedIds.filter(val => val !== id);
  state.pushHistory();
  engine.draw();
  updatePropertiesPanel();
  updateLayersPanel();
  showToast('Deleted layer');
};

window.startLayerRenaming = (spanEl, id) => {
  const currentName = spanEl.textContent.trim();
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'layer-name-input';
  input.value = currentName;
  
  spanEl.parentNode.replaceChild(input, spanEl);
  input.focus();
  input.select();
  
  const finishRenaming = () => {
    const nextName = input.value.trim() || currentName;
    const obj = state.objects.find(o => o.id === id);
    if (obj) {
      obj.name = nextName;
      state.pushHistory();
    }
    updateLayersPanel();
  };
  
  input.addEventListener('blur', finishRenaming);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finishRenaming();
    if (e.key === 'Escape') updateLayersPanel();
  });
};

// Layer reorder operations
function reorderSelectedLayers(direction) {
  if (state.selectedIds.length !== 1) return;
  const id = state.selectedIds[0];
  const index = state.objects.findIndex(o => o.id === id);
  if (index === -1) return;
  
  const obj = state.objects[index];
  
  switch(direction) {
    case 'forward':
      if (index < state.objects.length - 1) {
        state.objects.splice(index, 1);
        state.objects.splice(index + 1, 0, obj);
      }
      break;
    case 'backward':
      if (index > 0) {
        state.objects.splice(index, 1);
        state.objects.splice(index - 1, 0, obj);
      }
      break;
    case 'front':
      state.objects.splice(index, 1);
      state.objects.push(obj);
      break;
    case 'back':
      state.objects.splice(index, 1);
      state.objects.unshift(obj);
      break;
  }
  
  state.pushHistory();
  engine.draw();
  updateLayersPanel();
  showToast('Reordered layers');
}

// Bind layer order buttons
document.getElementById('layer-to-front').addEventListener('click', () => reorderSelectedLayers('front'));
document.getElementById('layer-forward').addEventListener('click', () => reorderSelectedLayers('forward'));
document.getElementById('layer-backward').addEventListener('click', () => reorderSelectedLayers('backward'));
document.getElementById('layer-to-back').addEventListener('click', () => reorderSelectedLayers('back'));

// --- IMAGE UPLOAD SUPPORT ---
const imgLoader = document.getElementById('image-uploader');
if (imgLoader) {
  imgLoader.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const src = event.target.result;
      
      // Load image properties to scale size
      const img = new Image();
      img.src = src;
      img.onload = () => {
        // Limit image boundaries inside default bounds
        let w = img.width;
        let h = img.height;
        const maxBoundary = 400;
        
        if (w > maxBoundary || h > maxBoundary) {
          const ratio = w / h;
          if (w > h) {
            w = maxBoundary;
            h = maxBoundary / ratio;
          } else {
            h = maxBoundary;
            w = maxBoundary * ratio;
          }
        }
        
        const id = generateId();
        const obj = {
          id,
          type: 'image',
          name: `Image ${state.objects.filter(o => o.type==='image').length+1}`,
          x: (state.canvasWidth - w) / 2, // Centered on canvas
          y: (state.canvasHeight - h) / 2,
          width: w,
          height: h,
          rotation: 0,
          opacity: 100,
          imgSrc: src,
          strokeColor: '#000000',
          strokeWidth: 0,
          visible: true,
          locked: false,
          _imgElement: img
        };
        
        state.objects.push(obj);
        state.selectedIds = [id];
        state.pushHistory();
        
        engine.draw();
        updatePropertiesPanel();
        updateLayersPanel();
        showToast('Uploaded image');
      };
    };
    reader.readAsDataURL(file);
    imgLoader.value = ''; // Reset uploader input
  });
}

// --- PROJECT SAVE / LOAD DIALOGS ---
const saveModal = document.getElementById('modal-save');
const newCanvasModal = document.getElementById('modal-new-canvas');

// Modal bindings
document.getElementById('btn-new-canvas').addEventListener('click', () => {
  newCanvasModal.classList.add('active');
  document.getElementById('new-canvas-width').value = state.canvasWidth;
  document.getElementById('new-canvas-height').value = state.canvasHeight;
});
document.getElementById('btn-new-close').addEventListener('click', () => newCanvasModal.classList.remove('active'));

document.getElementById('btn-new-create').addEventListener('click', () => {
  const w = parseInt(document.getElementById('new-canvas-width').value) || 800;
  const h = parseInt(document.getElementById('new-canvas-height').value) || 600;
  const bg = document.getElementById('new-canvas-bg').value;
  
  createNewCanvas(w, h, bg);
  newCanvasModal.classList.remove('active');
  showToast('Created new canvas template', 'success');
});

// Save Project trigger
document.getElementById('btn-save-project').addEventListener('click', () => {
  saveModal.classList.add('active');
  document.getElementById('save-project-name').value = state.projectName;
});
document.getElementById('btn-save-close').addEventListener('click', () => saveModal.classList.remove('active'));

// Download project .json file
document.getElementById('btn-save-download').addEventListener('click', () => {
  state.projectName = document.getElementById('save-project-name').value.trim() || 'My Awesome Design';
  
  // Clone project JSON removing internal cached elements
  const cleanObjects = state.objects.map(o => {
    const clone = { ...o };
    delete clone._imgElement;
    return clone;
  });
  
  const payload = JSON.stringify({
    canvasWidth: state.canvasWidth,
    canvasHeight: state.canvasHeight,
    canvasBg: state.canvasBg,
    projectName: state.projectName,
    objects: cleanObjects
  });
  
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.projectName.replace(/\s+/g, '_')}_project.json`;
  a.click();
  
  saveModal.classList.remove('active');
  showToast('Downloaded project JSON file', 'success');
});

// Save project to LocalStorage
document.getElementById('btn-save-local').addEventListener('click', () => {
  state.projectName = document.getElementById('save-project-name').value.trim() || 'My Awesome Design';
  
  // Clean cached elements
  const cleanObjects = state.objects.map(o => {
    const clone = { ...o };
    delete clone._imgElement;
    return clone;
  });
  
  const payload = JSON.stringify({
    canvasWidth: state.canvasWidth,
    canvasHeight: state.canvasHeight,
    canvasBg: state.canvasBg,
    projectName: state.projectName,
    objects: cleanObjects
  });
  
  localStorage.setItem('pixelcraft_autosave', payload);
  saveModal.classList.remove('active');
  showToast('Project saved to browser storage', 'success');
});

// Trigger Open loader file input
document.getElementById('btn-load-project').addEventListener('click', () => {
  document.getElementById('project-loader').click();
});

document.getElementById('project-loader').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = (event) => {
    const result = state.deserialize(event.target.result);
    if (result) {
      engine.initCanvasSize();
      engine.draw();
      updatePropertiesPanel();
      updateLayersPanel();
      showToast('Loaded project file', 'success');
    } else {
      showToast('Error reading project layout', 'error');
    }
  };
  reader.readAsText(file);
  e.target.value = ''; // Reset input uploader
});

// --- AUTOSAVE PROCESS ON WORKSPACE MODIFICATIONS ---
setInterval(() => {
  if (state.objects.length > 0) {
    const cleanObjects = state.objects.map(o => {
      const clone = { ...o };
      delete clone._imgElement;
      return clone;
    });
    const payload = JSON.stringify({
      canvasWidth: state.canvasWidth,
      canvasHeight: state.canvasHeight,
      canvasBg: state.canvasBg,
      projectName: state.projectName,
      objects: cleanObjects
    });
    localStorage.setItem('pixelcraft_autosave', payload);
  }
}, 10000); // Trigger localstorage autosave every 10 seconds

// --- CANVAS NAVIGATION & EXPORT OPTIONS ---
document.getElementById('btn-zoom-in').addEventListener('click', () => zoomAdjust(0.15));
document.getElementById('btn-zoom-out').addEventListener('click', () => zoomAdjust(-0.15));
document.getElementById('btn-zoom-reset').addEventListener('click', zoomReset);

document.getElementById('btn-toggle-grid').addEventListener('click', (e) => {
  state.gridVisible = !state.gridVisible;
  e.target.closest('button').classList.toggle('active', state.gridVisible);
  engine.draw();
});
document.getElementById('btn-toggle-snap').addEventListener('click', (e) => {
  state.snapToGrid = !state.snapToGrid;
  e.target.closest('button').classList.toggle('active', state.snapToGrid);
});

// Theme Toggle
const themeBtn = document.getElementById('btn-theme-toggle');
if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    const html = document.documentElement;
    const currentTheme = html.getAttribute('data-theme') || 'dark';
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', nextTheme);
    showToast(`Switched to ${nextTheme} theme`);
  });
}

// Export canvas image (Renders a high resolution offscreen canvas omitting grid overlay & selection handles)
function exportImage(format) {
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = state.canvasWidth;
  exportCanvas.height = state.canvasHeight;
  const exportCtx = exportCanvas.getContext('2d');
  
  // Fill background
  exportCtx.fillStyle = state.canvasBg;
  exportCtx.fillRect(0, 0, state.canvasWidth, state.canvasHeight);
  
  // Draw shapes on clean exports context without zoom coordinates and guides
  state.objects.forEach(obj => {
    ShapeRenderer.drawObject(exportCtx, obj);
  });
  
  // Trigger file downloading
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  
  const url = exportCanvas.toDataURL(mime, 0.95);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.projectName.replace(/\s+/g, '_')}_export.${ext}`;
  a.click();
  showToast(`Exported design as ${format.toUpperCase()}`, 'success');
}

document.getElementById('btn-export-png').addEventListener('click', () => exportImage('png'));
document.getElementById('btn-export-jpeg').addEventListener('click', () => exportImage('jpeg'));

// --- SLEEK TOAST SYSTEM ---
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span>${message}</span>
  `;
  
  container.appendChild(toast);
  
  // Trigger entrance slide
  setTimeout(() => {
    toast.classList.add('show');
  }, 50);
  
  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3000);
}
