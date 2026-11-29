# Сторонние компоненты прошивки Pybricks

Прошивки в этой папке — официальные архивы Pybricks v4.1.3, без изменений.
Они поставляются вместе с приложением, чтобы прошивка работала полностью офлайн.

Источник: https://github.com/pybricks/pybricks-micropython/releases/tag/v4.1.3

Каждый `.zip` содержит `firmware.metadata.json`, один или несколько бинарников
прошивки и файл `ReadMe_OSS.txt` с полными лицензионными уведомлениями именно
для этой модели хаба. These notices are preserved unchanged inside the archives.

Лицензия Pybricks: см. `LICENSE.txt`. MIT в этом файле применяется только к файлам
с заголовком `SPDX-License-Identifier: MIT`. Прошивка также содержит библиотеки
с другими лицензиями (в том числе BTstack с ограничениями на коммерческое
использование). Полный список — внутри `ReadMe_OSS.txt` каждого архива.

Дополнительные файлы:

- `extra/mboot.bin` — второй этап загрузчика для SPIKE Prime / MINDSTORMS Inventor
  (F4), источник: `bricks/primehub_f4/mboot.bin` в репозитории Pybricks v4.1.3.
- `extra/flash_driver.bin` — драйвер записи флеша для NXT в SAM-BA режиме,
  источник: `pybricksdev/_vendored/pynxt/resources/flash_driver.bin`.
  Этот файл распространяется по лицензии GPL-2.0-only.

based-pad не affiliated with LEGO Group or Pybricks. LEGO, MINDSTORMS, SPIKE,
Technic, BOOST и Pybricks являются товарными знаками соответствующих владельцев.
Прошивка загружается на устройство пользователя; риск повреждения хаба несёт
пользователь. Подробнее — в экране прошивки приложения.
