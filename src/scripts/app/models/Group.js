/**
 * @module App
 * @submodule models/Group
 */
define(['backbone', 'helpers/dateUtils', 'modules/Locale'], function (BB, dateUtils, Locale) {

    /**
     * Date group model
     * @class Group
     * @constructor
     * @extends Backbone.Model
     */
    let Group = BB.Model.extend({
        defaults: {
            /**
             * Title of the date group (Today, Yesterday, 2012, ...)
             * @attribute title
             * @type String
             * @default '<no title>'
             */
            title: '<no title>',

            /**
             * End date of date group (yesterdays date is midnight between yesterday and today) in unix time
             * @attribute date
             * @type Integer
             * @default 0
             */
            date: 0,

            /**
             * Identity of the group, namespaced per branch ("d12345", "w2026-23",
             * "m2026-2", "y2025"). Two branches could otherwise produce equal
             * values - the first Monday of a month is both "last week" and "1st of
             * the month" - and a title alone merges March 2025 with March 2026.
             * @attribute groupKey
             * @type String
             * @default ""
             */
            groupKey: ""
        },
        idAttribute: "groupKey"
    });

    /**
     * Gets date group attributes of given date
     * @method getGroup
     * @static
     * @param date {Integer|Date}
     * @return {Object} Object contaning title, date and groupKey attributes
     */
    Group.getGroup = (function () {
        const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
        const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
        let currentDate = null;
        let todayMidnight = null;
        let currentDaysSinceEpoch = null;
        let currentWeekOfYear = null;


        return function (date) {
            const itemDate = new Date(date);
            currentDate = currentDate || new Date();
            const itemDaysSinceEpoch = dateUtils.getDaysSinceEpoch(itemDate);
            currentDaysSinceEpoch = currentDaysSinceEpoch || dateUtils.getDaysSinceEpoch(currentDate);

            if (!todayMidnight) {
                todayMidnight = dateUtils.startOfDay(currentDate);
                setTimeout(function () {
                    todayMidnight = null;
                    currentDate = null;
                    currentDaysSinceEpoch = null;
                    currentWeekOfYear = null;
                }, 10000);
            }

            const itemMidnight = dateUtils.startOfDay(itemDate);

            let itemDateWeekOfYear = dateUtils.getWeekOfYear(itemDate);
            currentWeekOfYear = currentWeekOfYear || dateUtils.getWeekOfYear(currentDate);

            const difference = itemDaysSinceEpoch - currentDaysSinceEpoch;

            if (difference >= 0) {
                return {
                    title: Locale.TODAY.toUpperCase(),
                    date: dateUtils.addDays(todayMidnight, 5000), // 5000 = make sure "today" is the first element in list
                    groupKey: "d" + itemDaysSinceEpoch
                };
            }
            if (difference === -1) {
                return {
                    title: Locale.YESTERDAY.toUpperCase(),
                    date: todayMidnight,
                    groupKey: "d" + itemDaysSinceEpoch
                };
            }
            if (itemDateWeekOfYear === (currentWeekOfYear) && difference >= -7) {
                return {
                    title: Locale[days[itemDate.getDay()]].toUpperCase(),
                    date: dateUtils.addDays(itemMidnight, 1),
                    groupKey: "d" + itemDaysSinceEpoch
                };
            }
            if (itemDateWeekOfYear + 1 === currentWeekOfYear && difference >= -14) {
                return {
                    title: Locale.LAST_WEEK.toUpperCase(),
                    date: dateUtils.startOfWeek(currentDate),
                    groupKey: "w" + itemDate.getFullYear() + "-" + itemDateWeekOfYear
                };
            }
            if (itemDate.getMonth() === currentDate.getMonth() && itemDate.getFullYear() === currentDate.getFullYear()) {
                return {
                    title: Locale.EARLIER_THIS_MONTH.toUpperCase(),
                    date: dateUtils.startOfMonth(currentDate),
                    groupKey: "m" + itemDate.getFullYear() + "-" + itemDate.getMonth()
                };
            }
            if (itemDate.getFullYear() === currentDate.getFullYear()) {
                return {
                    title: Locale[months[itemDate.getMonth()]].toUpperCase(),
                    date: (new Date(itemDate.getFullYear(), itemDate.getMonth() + 1, 1, 0, 0, 0, 0)),
                    groupKey: "m" + itemDate.getFullYear() + "-" + itemDate.getMonth()
                };
            }
            return {
                title: itemDate.getFullYear(),
                date: (new Date(itemDate.getFullYear() + 1, 0, 1, 0, 0, 0, 0)),
                groupKey: "y" + itemDate.getFullYear()
            };
        };
    })();

    return Group;
});
