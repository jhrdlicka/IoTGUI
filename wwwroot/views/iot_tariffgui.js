app.controller('iotTariffScheduleController', function ($scope, $rootScope, $http) {
    $scope.packageName = 'iotTariffScheduleController';
    $scope.controllerName = $scope.packageName;

    $scope.hasLoadedSchedule = false;
    $scope.loadingSchedule = false;
    $scope.loadingCurrent = false;
    $scope.loadingNextChange = false;
    $scope.saving = false;

    $scope.fatalError = null;
    $scope.scheduleError = null;
    $scope.currentError = null;
    $scope.nextChangeError = null;
    $scope.saveError = null;
    $scope.formErrors = [];

    $scope.days = [];
    $scope.currentInfo = null;
    $scope.nextChangeInfo = null;

    function normalizeText(value) {
        return (value || '').toString().trim();
    }

    function apiUrl(path) {
        return $rootScope.ApiAddress + 'api/iot_tariff' + (path || '');
    }

    function pick(item, names) {
        if (!item || typeof item !== 'object')
            return null;

        for (var i = 0; i < names.length; i++) {
            var name = names[i];
            if (typeof item[name] !== 'undefined' && item[name] !== null)
                return item[name];
        }

        return null;
    }

    function pad2(number) {
        return number < 10 ? ('0' + number) : number.toString();
    }

    function toDateInput(value) {
        var text = normalizeText(value);
        if (text) {
            var match = text.match(/^(\d{4}-\d{2}-\d{2})/);
            if (match)
                return match[1];
        }

        var parsed = new Date(value);
        if (isNaN(parsed.getTime()))
            return '';

        return parsed.getFullYear() + '-' + pad2(parsed.getMonth() + 1) + '-' + pad2(parsed.getDate());
    }

    function normalizeIntervals(value) {
        if (!value)
            return '';

        if (angular.isArray(value)) {
            return value.map(function (interval) {
                if (!interval)
                    return null;

                if (typeof interval === 'string')
                    return normalizeText(interval);

                var from = pick(interval, ['from', 'From', 'start', 'Start', 'startTime', 'StartTime']);
                var to = pick(interval, ['to', 'To', 'end', 'End', 'endTime', 'EndTime']);
                if (!from || !to)
                    return null;

                return normalizeText(from) + '-' + normalizeText(to);
            }).filter(function (item) { return !!item; }).join(';');
        }

        return normalizeText(value);
    }

    function mapDay(item) {
        return {
            id: pick(item, ['id', 'Id']),
            hdoCode: normalizeText(pick(item, ['hdoCode', 'HdoCode', 'hdo_code', 'hdocode', 'HDOCode'])),
            validDate: toDateInput(pick(item, ['validDate', 'ValidDate', 'valid_date', 'validdate', 'date', 'Date'])),
            ntIntervals: normalizeIntervals(pick(item, ['ntIntervals', 'NtIntervals', 'nt_intervals', 'ntintervals', 'intervals', 'Intervals'])),
            timezone: normalizeText(pick(item, ['timezone', 'Timezone', 'timeZone', 'TimeZone', 'time_zone']))
        };
    }

    function mapScheduleResponse(data) {
        var rows = [];
        if (angular.isArray(data)) {
            rows = data;
        } else if (data && angular.isArray(data.days)) {
            rows = data.days;
        } else if (data && angular.isArray(data.items)) {
            rows = data.items;
        } else if (data && angular.isArray(data.schedule)) {
            rows = data.schedule;
        }

        return rows.map(mapDay).sort(function (a, b) {
            if (a.validDate === b.validDate)
                return (Number(a.id) || 0) - (Number(b.id) || 0);
            return (a.validDate < b.validDate) ? -1 : 1;
        });
    }

    function errorMessage(error) {
        if (!error)
            return 'Neznámá chyba.';
        if (error.status === 401 || error.status === 403)
            return 'Nemáte oprávnění pro správu tarifního kalendáře.';
        if (error.status === 404)
            return 'Požadovaná data nebyla nalezena.';
        if (error.status === 0)
            return 'Nepodařilo se spojit se serverem.';
        if (error.data && error.data.error)
            return error.data.error;
        if (error.data && typeof error.data === 'string')
            return error.data;
        return (error.status || '') + (error.statusText ? ' ' + error.statusText : ' Neočekávaná chyba serveru.');
    }

    function dateValueToApi(value) {
        if (!value)
            return '';

        if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime()))
            return value.getFullYear() + '-' + pad2(value.getMonth() + 1) + '-' + pad2(value.getDate());

        var text = normalizeText(value);
        var match = text.match(/^(\d{4}-\d{2}-\d{2})/);
        return match ? match[1] : '';
    }

    function parseDateForInput(value) {
        var text = normalizeText(value);
        var match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!match)
            return null;

        var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
        return isNaN(date.getTime()) ? null : date;
    }

    function buildDayPayload() {
        return {
            hdoCode: normalizeText($scope.editor.hdoCode) || null,
            validDate: dateValueToApi($scope.editor.validDate),
            ntIntervals: normalizeText($scope.editor.ntIntervals),
            timezone: normalizeText($scope.editor.timezone)
        };
    }

    function validateTimePart(value) {
        if (!/^(\d{2}):(\d{2})$/.test(value))
            return false;

        var parts = value.split(':');
        var hh = Number(parts[0]);
        var mm = Number(parts[1]);

        if (hh === 24 && mm === 0)
            return true;

        return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
    }

    function timeToMinutes(value) {
        if (value === '24:00')
            return 1440;

        var parts = value.split(':');
        return Number(parts[0]) * 60 + Number(parts[1]);
    }

    function validateIntervals(intervalsText, errors) {
        var parts = normalizeText(intervalsText).split(';').map(function (item) {
            return normalizeText(item);
        }).filter(function (item) {
            return !!item;
        });

        if (!parts.length) {
            errors.push('NT intervaly jsou povinné.');
            return;
        }

        var ranges = [];
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            var match = part.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
            if (!match) {
                errors.push('Interval "' + part + '" nemá formát HH:mm-HH:mm.');
                continue;
            }

            var from = match[1];
            var to = match[2];

            if (!validateTimePart(from) || !validateTimePart(to)) {
                errors.push('Interval "' + part + '" obsahuje neplatný čas.');
                continue;
            }

            var fromMinutes = timeToMinutes(from);
            var toMinutes = timeToMinutes(to);
            if (toMinutes <= fromMinutes) {
                errors.push('Interval "' + part + '" musí mít koncový čas větší než počáteční.');
                continue;
            }

            ranges.push({ from: fromMinutes, to: toMinutes, text: part });
        }

        ranges.sort(function (a, b) { return a.from - b.from; });
        for (var j = 1; j < ranges.length; j++) {
            if (ranges[j].from < ranges[j - 1].to)
                errors.push('Intervaly "' + ranges[j - 1].text + '" a "' + ranges[j].text + '" se překrývají.');
        }
    }

    function validateDayPayload(payload) {
        var errors = [];

        if (!payload.validDate)
            errors.push('Datum je povinné.');

        if (!payload.timezone)
            errors.push('Timezone je povinná.');

        validateIntervals(payload.ntIntervals, errors);

        return errors;
    }

    function resetEditor() {
        $scope.editor = {
            id: null,
            hdoCode: '',
            validDate: null,
            ntIntervals: '',
            timezone: 'Europe/Prague'
        };
        $scope.formErrors = [];
        $scope.saveError = null;
    }

    function loadCurrentAndNext() {
        $scope.currentInfo = null;
        $scope.nextChangeInfo = null;
        $scope.currentError = null;
        $scope.nextChangeError = null;

        $scope.loadingCurrent = true;
        $http({
            method: 'GET',
            url: apiUrl('/current'),
            withCredentials: true
        }).then(function (response) {
            $scope.currentInfo = response.data;
        }, function (error) {
            if (error.status !== 404)
                $scope.currentError = errorMessage(error);
        }).finally(function () {
            $scope.loadingCurrent = false;
        });

        $scope.loadingNextChange = true;
        $http({
            method: 'GET',
            url: apiUrl('/next_change'),
            withCredentials: true
        }).then(function (response) {
            $scope.nextChangeInfo = response.data;
        }, function (error) {
            if (error.status !== 404)
                $scope.nextChangeError = errorMessage(error);
        }).finally(function () {
            $scope.loadingNextChange = false;
        });
    }

    $scope.loadSchedule = function () {
        $scope.loadingSchedule = true;
        $scope.fatalError = null;
        $scope.scheduleError = null;

        $http({
            method: 'GET',
            url: apiUrl('/schedule'),
            withCredentials: true
        }).then(function (response) {
            $scope.days = mapScheduleResponse(response.data || []);
            $scope.hasLoadedSchedule = true;
            resetEditor();
            loadCurrentAndNext();
        }, function (error) {
            $scope.days = [];
            $scope.hasLoadedSchedule = true;
            if (error.status === 404)
                $scope.scheduleError = 'Nejsou definované žádné tarifní dny.';
            else
                $scope.scheduleError = errorMessage(error);
        }).finally(function () {
            $scope.loadingSchedule = false;
        });
    };

    $scope.startCreate = function () {
        resetEditor();
    };

    $scope.startEdit = function (day) {
        $scope.editor = {
            id: day.id,
            hdoCode: normalizeText(day.hdoCode),
            validDate: parseDateForInput(day.validDate),
            ntIntervals: normalizeText(day.ntIntervals),
            timezone: normalizeText(day.timezone || 'Europe/Prague')
        };

        $scope.formErrors = [];
        $scope.saveError = null;
    };

    $scope.saveDay = function () {
        $scope.saveError = null;
        var payload = buildDayPayload();
        var validationErrors = validateDayPayload(payload);
        $scope.formErrors = validationErrors;
        if (validationErrors.length)
            return;

        $scope.saving = true;
        var isEdit = !!$scope.editor.id;

        $http({
            method: isEdit ? 'PUT' : 'POST',
            url: isEdit ? apiUrl('/days/' + $scope.editor.id) : apiUrl('/days'),
            headers: { 'Content-Type': 'application/json' },
            withCredentials: true,
            data: payload
        }).then(function () {
            $rootScope.showtoast('success', isEdit ? 'Tarifní den byl upraven.' : 'Tarifní den byl vytvořen.', 'Tarifní kalendář');
            $scope.loadSchedule();
        }, function (error) {
            $scope.saveError = errorMessage(error);
        }).finally(function () {
            $scope.saving = false;
        });
    };

    $scope.deleteDay = function (day) {
        if (!day || !day.id)
            return;

        if (!window.confirm('Opravdu smazat tarifní den ' + (day.validDate || '') + '?'))
            return;

        $scope.saveError = null;
        $scope.formErrors = [];

        $http({
            method: 'DELETE',
            url: apiUrl('/days/' + day.id),
            withCredentials: true
        }).then(function () {
            $rootScope.showtoast('success', 'Tarifní den byl smazán.', 'Tarifní kalendář');
            $scope.loadSchedule();
        }, function (error) {
            $scope.saveError = errorMessage(error);
        });
    };

    resetEditor();
    $scope.loadSchedule();
});
