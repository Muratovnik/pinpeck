import { anchors, type Box, type Point } from '#src/model/geometry.ts'
import type { Choice, Operation, Outline } from '#src/pick/types.ts'
import { bounds, groups } from '#src/pick/geometry.ts'
import { loopBox, roundedFrame } from '#src/pick/loop.ts'
import { activeBox, adjustedBox, editable, visibleRegion, visibleRegions } from '#src/pick/model.ts'
import { primary, selection } from '#src/ui/palette.ts'
import { commentMarker } from '#src/ui/comment-marker.ts'

export function painter(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!
  const accent = () => canvas.style.getPropertyValue('--pin-color') || selection
  function start() {
    const dpr = window.devicePixelRatio || 1
    const width = Math.round(innerWidth * dpr),
      height = Math.round(innerHeight * dpr)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, innerWidth, innerHeight)
    c.lineJoin = 'round'
    c.lineCap = 'round'
  }
  function rect(b: Box, color: string, wash = false) {
    c.strokeStyle = color
    c.lineWidth = 1
    if (wash) {
      c.fillStyle = color + '16'
      c.fillRect(b.x, b.y, b.w, b.h)
      c.strokeStyle = '#ffffff'
      c.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1)
      c.strokeStyle = color
      c.setLineDash([5, 4])
    }
    c.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1)
    c.setLineDash([])
  }

  function label(b: Box, text: string, color: string) {
    c.font = '500 12px system-ui, sans-serif'
    const w = Math.min(innerWidth, c.measureText(text).width + 16)
    const x = Math.max(0, Math.min(innerWidth - w, b.x))
    const y = b.y >= 28 ? b.y - 27 : Math.min(innerHeight - 24, b.y + b.h + 4)
    c.fillStyle = color === selection ? primary : color
    c.beginPath()
    c.roundRect(x, y, w, 23, 5)
    c.fill()
    c.fillStyle = 'white'
    c.fillText(text, x + 8, y + 16, w - 16)
  }
  function loop(points: Point[], color: string, settled = false) {
    c.beginPath()
    for (const p of points) c.lineTo(...p)
    if (settled) {
      c.closePath()
      c.fillStyle = color
      c.globalAlpha = 0.03
      c.fill()
      c.globalAlpha = 1
    }
    c.strokeStyle = color
    c.lineWidth = 1.5
    c.stroke()
  }
  function draw(
    choices: Choice[],
    paths: Outline[],
    adjusting: boolean,
    hover: Box | undefined,
    caption: string,
    live?: { path: Outline; op: Operation; count?: number },
    transition?: Point[],
    handleOpacity = transition ? 0 : 1,
    // Each element has a frame of its own instead of one around all of them.
    apart = false,
  ) {
    start()
    const outline = accent()
    const color = live?.op === 'subtract' ? '#d43445' : outline
    const adjusted = adjustedBox(paths)
    const box =
      !paths.length && choices.length > 1
        ? apart
          ? undefined
          : activeBox(choices)
        : (adjusted ?? loopBox(paths, choices))
    const tracing = !!live
    const boxes = choices.filter((ch) => ch.active).map((ch) => ch.box)
    if (box || tracing) {
      c.fillStyle = color + '16'
      for (const b of boxes) c.fillRect(b.x, b.y, b.w, b.h)
      if (box && !tracing) loop(transition ?? roundedFrame(box), color, !transition)
    } else for (const b of groups(boxes)) rect(b, color)
    if (!adjusted) for (const region of visibleRegions(paths, boxes.length > 0)) rect(region, outline)
    if (hover && !live) {
      rect(hover, outline, true)
      if (caption) label(hover, caption, outline)
    }
    for (const { active, pinned, point, box } of choices) {
      // An element that is being edited has its handles there, and its text must stay readable.
      if (!active || !pinned || !point || apart) continue
      const body = commentMarker(box, point, { x: 0, y: 0, w: innerWidth, h: innerHeight })
      const bubble = new Path2D(body.data)
      c.save()
      c.translate(body.x, body.y)
      c.scale(body.scaleX, body.scaleY)
      c.lineJoin = body.lineJoin
      c.shadowColor = '#07152b66'
      c.shadowOffsetY = 2
      c.shadowBlur = 5
      c.fillStyle = body.fill
      c.fill(bubble)
      c.shadowColor = 'transparent'
      c.lineWidth = body.strokeWidth
      c.strokeStyle = body.stroke
      c.stroke(bubble)
      c.restore()
    }
    const path = live?.path ?? (adjusting && handleOpacity > 0 ? editable(paths, choices) : undefined)
    if (!path) return
    const b = bounds(path)
    if (live || (!box && paths.length && !visibleRegion(path, boxes.length > 0))) {
      if (path.tool === 'loop') loop(path.points, color)
      else rect(b, color, true)
    }
    if (adjusting) {
      c.globalAlpha = handleOpacity
      for (const [u, v] of anchors) {
        const x = b.x + b.w * u,
          y = b.y + b.h * v
        c.fillStyle = 'white'
        c.strokeStyle = outline
        c.lineWidth = 1.25
        c.fillRect(x - 4, y - 4, 8, 8)
        c.strokeRect(x - 4, y - 4, 8, 8)
      }
      c.globalAlpha = 1
    }
    if (live && (live.count !== undefined || path.tool === 'space'))
      label(
        b,
        path.tool === 'space'
          ? Math.round(b.w) + ' × ' + Math.round(b.h)
          : (live.op === 'subtract' ? '−' : '+') + live.count,
        color,
      )
  }
  return draw
}
