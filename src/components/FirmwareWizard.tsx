import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Download, ShieldAlert } from 'lucide-react';
import { api, events } from '../lib/tauri';
import type { EmbeddedFirmware, FirmwareProgress } from '../types';

interface FirmwareWizardProps {
  lang: 'ru' | 'en';
  onClose: () => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}

type Step = 0 | 1 | 2 | 3 | 4;

const copy = {
  ru: {
    title: 'Установка прошивки Pybricks',
    step: (n: number, total: number) => `Шаг ${n} из ${total}`,
    disclaimerTitle: 'Важно: это не официальное приложение',
    disclaimer:
      'Based Pad не связан с Pybricks, LEGO Group и не распространяет их прошивки от их имени. Выполняется установка официальной прошивки Pybricks v4.1.3 из встроенного в приложение архива без изменений. Прошивка заменяет ПО хаба и может привести к потере данных. continuation: вы действуете на свой страх и риск.',
    official: 'Публичная оферта и обработка данных Pybricks Code',
    officialText:
      'Согласие с условиями использования и обработкой данных требуется сайтом pybrickscode.com. Если вы не согласны с условиями Pybricks, не продолжайте. Based Pad не собирает и не передаёт ваши данные; прошивка работает полностью офлайн.',
    model: 'Модель хаба',
    auto: 'Не знаю (определить автоматически)',
    modelHint:
      'Если модель неизвестна, приложение само определит хаб по Bluetooth или USB. Для Bluetooth выключите хаб, зажмите кнопку и включите его снова — он войдёт в режим обновления.',
    usbHint:
      'Для USB подключите хаб в режиме DFU/bootloader. Для NXT и EV3 следуйте инструкции производителя по входу в режим обновления.',
    instructionsTitle: 'Перед началом',
    instructions: [
      'Подключите хаб к компьютеру или включите его рядом с компьютером с Bluetooth.',
      'Переведите хаб в режим обновления: для Bluetooth — зажмите кнопку на выключенном хабе и включите его; для USB — используйте режим DFU/bootloader.',
      'Не отключайте хаб и не закрывайте приложение во время прошивки.',
      'После завершения хаб перезапустится автоматически.',
    ],
    consent:
      'Я прочитал(а) и принимаю условия использования Pybricks, лицензионные условия и обработку данных. Я понимаю, что Based Pad не имеет отношения к Pybricks/LEGO и не несёт ответственности за прошивку.',
    licenseTitle: 'Лицензии и сторонние компоненты',
    licenseLoading: 'Загружаем тексты лицензий…',
    offline: 'Прошивка полностью офлайн: скачивание файлов не требуется.',
    back: 'Назад',
    next: 'Далее',
    install: 'Установить прошивку',
    cancel: 'Отмена',
    flashing: 'Идёт прошивка…',
    success: (message: string) => `Готово. ${message}`,
    failed: (message: string) => `Ошибка прошивки: ${message}`,
    noConsent: 'Для продолжения нужно принять условия.',
  },
  en: {
    title: 'Install Pybricks firmware',
    step: (n: number, total: number) => `Step ${n} of ${total}`,
    disclaimerTitle: 'Important: this is not an official app',
    disclaimer:
      'Based Pad is not affiliated with Pybricks or the LEGO Group and does not distribute their firmware on their behalf. This installs the official, unmodified Pybricks v4.1.3 firmware from the archive bundled with the app. Flashing replaces hub software and may erase data. Continuation is at your own risk.',
    official: 'Pybricks Code terms and data processing',
    officialText:
      'Acceptance of the terms of use and data processing is required by pybrickscode.com. If you do not agree with Pybricks terms, do not continue. Based Pad does not collect or transmit your data; flashing works completely offline.',
    model: 'Hub model',
    auto: "I don't know (detect automatically)",
    modelHint:
      'If unsure, the app detects the hub over Bluetooth or USB. For Bluetooth, power the hub off, hold the button and power it on again to enter update mode.',
    usbHint:
      'For USB, connect the hub in DFU/bootloader mode. For NXT and EV3 follow the manufacturer instructions to enter update mode.',
    instructionsTitle: 'Before you start',
    instructions: [
      'Connect the hub to the computer or place it nearby with Bluetooth enabled.',
      'Enter update mode: for Bluetooth hold the button on the powered-off hub while turning it on; for USB use DFU/bootloader mode.',
      'Do not disconnect the hub or close the app during flashing.',
      'The hub restarts automatically when finished.',
    ],
    consent:
      'I have read and agree to the license terms and conditions and data processing. I understand that Based Pad is not affiliated with Pybricks/LEGO and is not responsible for the firmware.',
    licenseTitle: 'Licenses and third-party components',
    licenseLoading: 'Loading license texts…',
    offline: 'Flashing is fully offline: no downloads required.',
    back: 'Back',
    next: 'Next',
    install: 'Install firmware',
    cancel: 'Cancel',
    flashing: 'Flashing…',
    success: (message: string) => `Done. ${message}`,
    failed: (message: string) => `Flashing failed: ${message}`,
    noConsent: 'You must accept the terms to continue.',
  },
};

const STEPS = 5;

export default function FirmwareWizard({ lang, onClose, onDone, onError }: FirmwareWizardProps) {
  const t = copy[lang];
  const [step, setStep] = useState<Step>(0);
  const [consent, setConsent] = useState(false);
  const [firmwares, setFirmwares] = useState<EmbeddedFirmware[]>([]);
  const [selected, setSelected] = useState('auto');
  const [license, setLicense] = useState(t.licenseLoading);
  const [progress, setProgress] = useState<FirmwareProgress | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.listEmbeddedFirmware(), api.firmwareLicense()])
      .then(([list, text]) => {
        if (!alive) return;
        setFirmwares(list.filter(item => item.supported));
        setLicense(text);
      })
      .catch(error => onError(String(error)));
    return () => {
      alive = false;
    };
  }, [onError]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void events.onFirmwareProgress(update => setProgress(update)).then(fn => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const next = () => {
    if (step === 1 && !consent) {
      onError(t.noConsent);
      return;
    }
    setStep(current => Math.min(STEPS - 1, current + 1) as Step);
  };

  const start = async () => {
    setBusy(true);
    setProgress({ stage: 'prepare', percent: 0, message: '' });
    try {
      const message = await api.flashEmbeddedFirmware(selected);
      onDone(t.success(message));
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onError(t.failed(message));
      setStep(2);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="firmware-wizard" role="dialog" aria-modal="true" aria-label={t.title}>
        <header className="firmware-wizard-header">
          <div>
            <h2>{t.title}</h2>
            <span className="firmware-wizard-step">{t.step(step + 1, STEPS)}</span>
          </div>
          <button className="btn btn-sm" onClick={onClose} disabled={busy}>
            {t.cancel}
          </button>
        </header>

        <div className="firmware-wizard-body">
          {step === 0 && (
            <section className="firmware-wizard-section">
              <div className="firmware-warning">
                <ShieldAlert size={18} />
                <div>
                  <h3>{t.disclaimerTitle}</h3>
                  <p>{t.disclaimer}</p>
                </div>
              </div>
              <div className="firmware-card">
                <h3>{t.official}</h3>
                <p>{t.officialText}</p>
              </div>
              <p className="firmware-offline">{t.offline}</p>
            </section>
          )}

          {step === 1 && (
            <section className="firmware-wizard-section">
              <label className="firmware-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={event => setConsent(event.target.checked)}
                />
                <span>{t.consent}</span>
              </label>
              <div className="firmware-card">
                <h3>{t.licenseTitle}</h3>
                <pre className="firmware-license">{license}</pre>
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="firmware-wizard-section">
              <div className="firmware-card">
                <h3>{t.instructionsTitle}</h3>
                <ol>
                  {t.instructions.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ol>
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="firmware-wizard-section">
              <h3>{t.model}</h3>
              <div className="firmware-models">
                <button
                  type="button"
                  className={`firmware-model ${selected === 'auto' ? 'selected' : ''}`}
                  onClick={() => setSelected('auto')}
                >
                  <span>{t.auto}</span>
                  {selected === 'auto' && <Check size={14} />}
                </button>
                {firmwares.map(item => (
                  <button
                    key={item.key}
                    type="button"
                    className={`firmware-model ${selected === item.key ? 'selected' : ''}`}
                    onClick={() => setSelected(item.key)}
                  >
                    <span>{item.label} · {item.version}</span>
                    {selected === item.key && <Check size={14} />}
                  </button>
                ))}
              </div>
              <p className="firmware-offline">{t.modelHint}</p>
              <p className="firmware-offline">{t.usbHint}</p>
            </section>
          )}

          {step === 4 && (
            <section className="firmware-wizard-section">
              {progress && (
                <div className="firmware-progress">
                  <div className="firmware-progress-label">{progress.message || t.flashing}</div>
                  <div className="firmware-progress-track">
                    <div
                      className="firmware-progress-fill"
                      style={{ width: `${Math.max(2, progress.percent)}%` }}
                    />
                  </div>
                  <div className="firmware-progress-percent">{progress.percent}%</div>
                </div>
              )}
              <p className="firmware-offline">{t.offline}</p>
            </section>
          )}
        </div>

        <footer className="firmware-wizard-footer">
          <button
            className="btn"
            onClick={() => setStep(current => Math.max(0, current - 1) as Step)}
            disabled={step === 0 || busy}
          >
            <ArrowLeft size={14} /> {t.back}
          </button>
          {step < 3 ? (
            <button className="btn btn-green" onClick={next}>
              {t.next} <ArrowRight size={14} />
            </button>
          ) : step === 3 ? (
            <button className="btn btn-accent" onClick={start} disabled={busy}>
              <Download size={14} /> {t.install}
            </button>
          ) : (
            <span />
          )}
        </footer>
      </div>
    </div>
  );
}
