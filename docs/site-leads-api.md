# Заявки с сайта: API

Сервер сайта отправляет заявку, она сразу появляется в CRM → «Заявки».

```
POST https://godvdele.com/api/leads
Authorization: Bearer <ТОКЕН>
Content-Type: application/json
```

| Поле | Обязательно | Описание |
| --- | --- | --- |
| `name` | да | Имя, до 200 символов |
| `phone` | да | Телефон в любом формате, не меньше 7 цифр, до 40 символов |
| `description` | нет | Текст заявки, до 4000 символов |

```bash
curl -X POST https://godvdele.com/api/leads \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Имя","phone":"+992 90 000 00 00","description":"Хочу узнать о программе"}'
```

| Код | Ответ | Что делать |
| --- | --- | --- |
| 201 | `{"ok":true,"id":"…"}` | Заявка принята |
| 200 | `{"ok":true,"id":"…","duplicate":true}` | Такая же заявка уже пришла за последние 10 минут, вторая не создана |
| 400 | `{"error":"…"}` | Тело не JSON |
| 401 | `{"error":"…"}` | Нет токена или он неверный |
| 422 | `{"error":"…","fields":{"phone":"…"}}` | Ошибка в поле |
| 500 | `{"error":"…"}` | Повторить позже: повтор безопасен |

- Отправляйте только с сервера. Токен в коде страницы увидит любой посетитель; запросы из браузера с другого домена не поддерживаются (нет CORS).
- Адрес без `www`: `www.godvdele.com` отвечает перенаправлением.
- Принимается и `application/x-www-form-urlencoded`.

## Токены

В базе (`api_tokens`) хранится только sha256. Новый токен: `openssl rand -hex 32` с приставкой `gvd_`, затем строка с `scope = 'leads'`
и хешем. Отозвать: `UPDATE api_tokens SET revoked_at = now() WHERE name = '…'`.
