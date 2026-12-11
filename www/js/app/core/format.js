/* Money as shown in the app, in the locale's currency and conventions (core/i18n.js): £1234.50 and £6,200 in
   English, 1.234,50 € and 6.200 € in German, CHF 1’234.50 for Swiss places. The amounts are the app's
   illustrative figures; they are not converted between currencies. */
import { formatAmount, formatMoney } from "./i18n.js";
export const money = (n) => formatMoney(n);
export const pounds = (n) => formatAmount(n);
