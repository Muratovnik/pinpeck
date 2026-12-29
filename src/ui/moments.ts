import { html, nothing, type TemplateResult } from 'lit'
import { Camera, ChevronRight, Diff, Film, ImagePlus, Plus, Trash2, X, type IconNode } from 'lucide'
import type { EditorAction, EditorState } from '#src/editor/state.ts'
import { changeText, stepText } from '#src/inspect/story.ts'
import { t } from '#src/locale/index.ts'
import { icon } from '#src/ui/icons.ts'

type Button = (
  action: EditorAction,
  label: string,
  node: IconNode,
  options?: { text?: string; cls?: string; disabled?: boolean; shortcut?: string },
) => TemplateResult

const steps = ({ lead, awaiting }: EditorState) =>
  lead?.steps?.length
    ? html`<p class="small" data-steps>
        ${t(awaiting ? 'editor.recorded' : 'inspect.steps')}: ${lead.steps.map(stepText).join(', ')}
      </p>`
    : nothing

/** The way to a note with several moments, for a note that has one. */
export function firstMoment(s: EditorState, button: Button) {
  if (s.moments.length || !(s.bounds || s.savedPictures)) return nothing
  const label = t('editor.addMoment')
  const progress = s.capturingAnimation
  const animation = t(progress ? 'editor.cancelMoment' : 'editor.captureAnimation')
  return html`<div title=${t('editor.addMomentHint')}>
      ${button({ type: 'addMoment' }, label, ImagePlus, { text: label, cls: 'moment-add', disabled: s.busy || !s.canAddMoment })}
    </div>
    ${
      s.animationHint
        ? html`<span class="small">${s.animationHint}</span>`
        : s.canAnimate || progress
          ? html`<div class="row">
              ${button({ type: progress ? 'cancelAnimation' : 'captureAnimation' }, animation, progress ? X : Film, { text: animation, cls: 'moment-add' })}
              ${progress ? html`<span role="status" class="small">${progress}</span>` : nothing}
            </div>`
          : nothing
    }`
}

/** The moments of the note in order, and what led to the open one. */
export function moments(s: EditorState, button: Button, send: (action: EditorAction) => void) {
  if (!s.moments.length) return nothing
  const number = s.at + 1
  const capture = t('editor.captureMoment', { number })
  return html`<div class="moments" role="group" aria-label=${t('editor.moments')}>
      ${s.moments.map(({ comment, thumb }, index) => {
        const open = index === s.at
        const label = t('editor.openMoment', { number: index + 1 })
        return html`<button
          class="moment"
          data-action="openMoment"
          data-index=${index}
          aria-label=${label}
          aria-pressed=${String(open)}
          title=${comment ? label + ' · ' + comment.slice(0, 80) : label}
          ?disabled=${!open && !s.canLeaveMoment}
          @click=${() => send({ type: 'openMoment', index })}
        >
          ${thumb ? html`<img src=${thumb} alt="" />` : nothing}<span>${index + 1}</span>
        </button>`
      })}
      ${
        s.awaiting
          ? nothing
          : html`${button({ type: 'addMoment' }, t('editor.addMoment'), Plus, { disabled: !s.canAddMoment })}
              <span class="grow"></span>
              ${button({ type: 'removeMoment' }, t(s.keepsMoment ? 'editor.removeFirstMoment' : 'editor.removeMoment', { number }), Trash2, { cls: 'danger', disabled: s.busy || !!s.voice || s.keepsMoment })}`
      }
    </div>
    ${
      s.awaiting
        ? html`<div class="awaiting stack">
            <p class="small">${t('editor.awaitingMoment')}</p>
            ${steps(s)}
            <div class="row">
              ${button({ type: 'captureMoment' }, capture, Camera, { text: capture, cls: 'primary grow', shortcut: s.preferences.interactShortcut })}
              ${button({ type: 'cancelMoment' }, t('editor.cancelMoment'), X, { text: t('editor.cancelMoment'), cls: 'outline' })}
            </div>
          </div>`
        : steps(s)
    }`
}

/** The list of changes as an agent gets it. */
export function differences({ lead }: EditorState) {
  if (!lead?.changes) return nothing
  const { changes, unlisted = 0 } = lead
  return html`<details data-changes>
    <summary>
      ${icon(Diff)}${t('inspect.changes')}<small>${changes.length + unlisted}</small>${icon(ChevronRight, 15)}
    </summary>
    <ul class="scroll changes small">
      ${changes.map((change) => html`<li title=${change.selector}>${changeText(change)}</li>`)}
      ${unlisted ? html`<li>${t('inspect.unlisted', { count: unlisted })}</li>` : nothing}
    </ul>
  </details>`
}
