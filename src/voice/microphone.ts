import { microphonePreference, openMicrophone } from '#src/voice/protocol.ts'

const params = new URLSearchParams(location.search)
const ru = params.get('lang') === 'ru'
document.documentElement.lang = ru ? 'ru' : 'en'
const heading = document.querySelector('h1')!
const message = document.querySelector('p')!
const cancel = document.querySelector('button')!
cancel.textContent = ru ? 'Отмена' : 'Cancel'
cancel.onclick = () => window.close()

if (params.get('mode') === 'settings') {
  heading.textContent = ru ? 'Микрофон для записи' : 'Recording microphone'
  message.textContent = ru
    ? 'Разрешите доступ к микрофону, чтобы увидеть список устройств.'
    : 'Allow microphone access to see available devices.'
  void settings().catch((error) => {
    message.textContent =
      error.name === 'NotAllowedError'
        ? ru
          ? 'Разрешите Pinpeck доступ к микрофону в Chrome.'
          : 'Allow microphone access for Pinpeck in Chrome.'
        : ru
          ? 'Проверьте подключение микрофона и повторите попытку.'
          : 'Check your microphone connection and try again.'
  })
} else {
  heading.textContent = ru ? 'Доступ к микрофону' : 'Microphone access'
  message.textContent = ru
    ? 'Разрешите Pinpeck использовать микрофон в запросе Chrome. Запись начнётся сразу после разрешения.'
    : 'Allow Pinpeck to use your microphone in the Chrome prompt. Recording will start as soon as you allow access.'
  const port = chrome.runtime.connect({ name: 'voice-host' })
  port.onDisconnect.addListener(() => window.close())
  port.onMessage.addListener(({ deviceId }) => {
    void request(deviceId).then(
      () => port.postMessage('granted'),
      (error) => port.postMessage({ error: error.name }),
    )
  })
}

async function request(deviceId?: string) {
  const stream = await openMicrophone(deviceId)
  stream.getTracks().forEach((track) => track.stop())
}

async function settings() {
  const { state } = await navigator.permissions.query({ name: 'microphone' })
  if (state !== 'granted') await request()
  const saved = await microphonePreference()
  const select = document.querySelector('select')!
  const apply = document.querySelector<HTMLButtonElement>('.primary')!
  select.add(new Option(ru ? 'По умолчанию в системе' : 'System default', ''))
  for (const device of await navigator.mediaDevices.enumerateDevices()) {
    if (device.kind !== 'audioinput' || !device.deviceId || device.deviceId === 'default') continue
    select.add(
      new Option(device.label || (ru ? 'Микрофон ' : 'Microphone ') + select.length, device.deviceId),
    )
  }
  select.value = saved?.id ?? ''
  if (select.selectedIndex === -1) {
    message.textContent = ru
      ? 'Прошлый микрофон недоступен. Выберите другой.'
      : 'Previous microphone unavailable. Choose another.'
    select.selectedIndex = 0
  } else {
    message.textContent = ru ? 'Выбор действует со следующей записи.' : 'Applies from your next recording.'
  }
  select.hidden = false
  select.focus()
  apply.textContent = ru ? 'Применить' : 'Apply'
  apply.hidden = false
  apply.onclick = async () => {
    apply.disabled = select.disabled = cancel.disabled = true
    try {
      if (select.value) {
        await chrome.storage.local.set({
          microphone: { id: select.value, label: select.selectedOptions[0].text },
        })
      } else await chrome.storage.local.remove('microphone')
      window.close()
    } catch {
      message.textContent = ru ? 'Не удалось сохранить выбор.' : 'Could not save your choice.'
      apply.disabled = select.disabled = cancel.disabled = false
    }
  }
}
