app.factory('workflowApi', function ($http, $rootScope) {
    function apiUrl(suffix) {
        return $rootScope.ApiAddress + 'api/workflows' + (suffix || '');
    }

    function parseWorkflow(item) {
        var workflow = angular.copy(item || {});
        workflow.definition = null;
        workflow.definitionParseError = null;

        if (workflow.definitionjson) {
            try {
                workflow.definition = JSON.parse(workflow.definitionjson);
            }
            catch (error) {
                workflow.definitionParseError = error.message || 'Neplatný JSON.';
            }
        }

        if (!workflow.definition || typeof workflow.definition !== 'object') {
            workflow.definition = {
                operator: 'all',
                conditions: [],
                trigger: { mode: 'on_transition', cooldownSeconds: 3600 },
                actions: []
            };
        }

        if (!angular.isArray(workflow.definition.conditions))
            workflow.definition.conditions = [];
        if (!angular.isArray(workflow.definition.actions))
            workflow.definition.actions = [];
        if (!workflow.definition.trigger)
            workflow.definition.trigger = { mode: 'on_transition', cooldownSeconds: 3600 };

        return workflow;
    }

    return {
        list: function () {
            return $http({
                method: 'GET',
                url: apiUrl(),
                withCredentials: true
            }).then(function (response) {
                return (response.data || []).map(parseWorkflow);
            });
        },
        get: function (id) {
            return $http({
                method: 'GET',
                url: apiUrl('/' + id),
                withCredentials: true
            }).then(function (response) {
                return parseWorkflow(response.data);
            });
        },
        create: function (payload) {
            return $http({
                method: 'POST',
                url: apiUrl(),
                headers: { 'Content-Type': 'application/json' },
                withCredentials: true,
                data: payload
            });
        },
        update: function (id, payload) {
            return $http({
                method: 'PUT',
                url: apiUrl('/' + id),
                headers: { 'Content-Type': 'application/json' },
                withCredentials: true,
                data: payload
            });
        },
        enable: function (id) {
            return $http({
                method: 'PUT',
                url: apiUrl('/' + id + '/enable'),
                withCredentials: true
            });
        },
        disable: function (id) {
            return $http({
                method: 'PUT',
                url: apiUrl('/' + id + '/disable'),
                withCredentials: true
            });
        },
        remove: function (id) {
            return $http({
                method: 'DELETE',
                url: apiUrl('/' + id),
                withCredentials: true
            });
        },
        loadDevices: function () {
            return $http({
                method: 'GET',
                url: $rootScope.ApiAddress + 'api/iot_device',
                withCredentials: true
            }).then(function (response) {
                return (response.data || []).map(function (device) {
                    return {
                        id: device.id,
                        code: device.code,
                        name: device.name || device.code
                    };
                }).sort(function (a, b) {
                    return (a.name + a.code).localeCompare(b.name + b.code);
                });
            });
        },
        parse: parseWorkflow
    };
});

app.directive('workflowDevicePicker', function () {
    return {
        restrict: 'E',
        require: 'ngModel',
        scope: {
            devices: '='
        },
        template: '' +
            '<div class="workflow-device-picker">' +
                '<input class="form-control" type="text" ng-model="search" ng-change="change()" ng-focus="open=true" ng-blur="blur()" autocomplete="off">' +
                '<div class="workflow-device-picker__menu" ng-if="open && filteredDevices().length">' +
                    '<button type="button" ng-repeat="device in filteredDevices() track by device.code" ng-mousedown="select(device)">' +
                        '<strong>{{device.name}}</strong><span>{{device.code}}</span>' +
                    '</button>' +
                '</div>' +
            '</div>',
        link: function (scope, element, attributes, ngModel) {
            scope.search = '';
            scope.open = false;

            ngModel.$render = function () {
                scope.search = ngModel.$viewValue || '';
            };

            scope.filteredDevices = function () {
                var query = (scope.search || '').toLowerCase();
                return (scope.devices || []).filter(function (device) {
                    return !query ||
                        (device.name || '').toLowerCase().indexOf(query) !== -1 ||
                        (device.code || '').toLowerCase().indexOf(query) !== -1;
                });
            };

            scope.change = function () {
                ngModel.$setViewValue(scope.search);
                scope.open = true;
            };

            scope.select = function (device) {
                scope.search = device.code;
                ngModel.$setViewValue(device.code);
                scope.open = false;
            };

            scope.blur = function () {
                setTimeout(function () {
                    scope.$applyAsync(function () {
                        scope.open = false;
                    });
                }, 150);
            };
        }
    };
});

app.controller('workflowListController', function ($scope, $rootScope, $location, workflowApi, guialert) {
    $scope.packageName = 'workflowListController';
    $scope.controllerName = $scope.packageName;
    $scope.workflows = [];
    $scope.loading = true;
    $scope.error = null;
    $scope.filters = {
        searchText: '',
        stateFilter: 'all'
    };
    $scope.busyId = null;

    $scope.workflowCount = function (workflow, property) {
        return workflow.definition && angular.isArray(workflow.definition[property]) ? workflow.definition[property].length : 0;
    };

    $scope.filteredWorkflows = function () {
        var search = (($scope.filters && $scope.filters.searchText) || '').toLowerCase().trim();
        var stateFilter = ($scope.filters && $scope.filters.stateFilter) || 'all';

        return $scope.workflows.filter(function (workflow) {
            var name = (workflow.name || '').toLowerCase();
            var description = (workflow.description || '').toLowerCase();
            var matchesSearch = !search || name.indexOf(search) !== -1 || description.indexOf(search) !== -1;
            var matchesState = stateFilter === 'all' ||
                (stateFilter === 'enabled' && workflow.enabled) ||
                (stateFilter === 'disabled' && !workflow.enabled);
            return matchesSearch && matchesState;
        });
    };

    function errorMessage(error) {
        if (error.status === 401 || error.status === 403)
            return 'Nemáte oprávnění provést tuto administrativní operaci.';
        if (error.status === 404)
            return 'Workflow API není na serveru dostupné (endpoint /api/workflows vrací 404). Je potřeba nasadit odpovídající verzi IoTAPI.';
        if (error.data && error.data.error)
            return error.data.error;
        if (error.status === 0)
            return 'Nepodařilo se spojit se serverem.';
        return (error.status || '') + (error.statusText ? ' ' + error.statusText : ' Neočekávaná chyba serveru.');
    }

    function showError(error, title) {
        $scope.error = errorMessage(error);
        $rootScope.showtoast('error', $scope.error, title || 'Workflow');
    }

    $scope.load = function () {
        $scope.loading = true;
        $scope.error = null;
        workflowApi.list().then(function (items) {
            $scope.workflows = items;
        }, function (error) {
            showError(error, 'Načtení workflow');
        }).finally(function () {
            $scope.loading = false;
        });
    };

    $scope.toggle = function (workflow) {
        if ($scope.busyId)
            return;

        $scope.busyId = workflow.id;
        var request = workflow.enabled ? workflowApi.disable(workflow.id) : workflowApi.enable(workflow.id);
        request.then(function () {
            workflow.enabled = !workflow.enabled;
            $rootScope.showtoast('success', workflow.enabled ? 'Workflow bylo zapnuto.' : 'Workflow bylo vypnuto.', 'Workflow');
        }, function (error) {
            showError(error, 'Změna stavu workflow');
        }).finally(function () {
            $scope.busyId = null;
        });
    };

    $scope.remove = function (workflow) {
        if ($scope.busyId || !window.confirm('Opravdu chcete workflow "' + workflow.name + '" smazat?'))
            return;

        $scope.busyId = workflow.id;
        workflowApi.remove(workflow.id).then(function () {
            $scope.workflows = $scope.workflows.filter(function (item) {
                return item.id !== workflow.id;
            });
            $rootScope.showtoast('success', 'Workflow bylo smazáno.', 'Workflow');
        }, function (error) {
            showError(error, 'Smazání workflow');
        }).finally(function () {
            $scope.busyId = null;
        });
    };

    $scope.edit = function (workflow) {
        $location.path('/administration/workflows/' + workflow.id + '/edit');
    };

    $scope.load();
});

app.controller('workflowEditController', function ($scope, $rootScope, $routeParams, $location, $window, $q, workflowApi, guialert) {
    $scope.packageName = 'workflowEditController';
    $scope.controllerName = $scope.packageName;
    $scope.isNew = !$routeParams.id;
    $scope.workflowId = $routeParams.id;
    $scope.loading = true;
    $scope.saving = false;
    $scope.error = null;
    $scope.validationErrors = [];
    $scope.devices = [];
    $scope.deviceLoadError = null;
    $scope.originalDefinitionJson = null;
    $scope.initialSnapshot = null;
    $scope.saved = false;

    $scope.operatorOptions = [
        { value: 'equals', label: 'rovná se' },
        { value: 'not_equals', label: 'nerovná se' },
        { value: 'less_than', label: 'menší než' },
        { value: 'less_than_or_equal', label: 'menší nebo rovno' },
        { value: 'greater_than', label: 'větší než' },
        { value: 'greater_than_or_equal', label: 'větší nebo rovno' },
        { value: 'between', label: 'v rozmezí' },
        { value: 'outside', label: 'mimo rozmezí' }
    ];
    $scope.conditionTypes = [
        { value: 'sample_value', label: 'Hodnota vzorku' },
        { value: 'sample_duration', label: 'Hodnota po dobu' },
        { value: 'sample_changed', label: 'Změna hodnoty' },
        { value: 'sample_aggregate', label: 'Agregovaná hodnota' },
        { value: 'time_window', label: 'Časové okno' }
    ];
    $scope.conditionOperators = [
        { value: 'all', label: 'Všechny podmínky musí být splněny' },
        { value: 'any', label: 'Stačí splnění jedné podmínky' }
    ];
    $scope.triggerModes = [
        { value: 'on_transition', label: 'Na přechodu do splněno' },
        { value: 'while_true', label: 'Opakovat během splnění' }
    ];
    $scope.aggregateOptions = [
        { value: 'average', label: 'Průměr' },
        { value: 'min', label: 'Minimum' },
        { value: 'max', label: 'Maximum' },
        { value: 'sum', label: 'Součet' }
    ];
    $scope.directionOptions = [
        { value: 'any', label: 'Libovolná změna' },
        { value: 'rising', label: 'Zvýšení' },
        { value: 'falling', label: 'Snížení' }
    ];
    $scope.days = [
        { value: 'Monday', label: 'Po' },
        { value: 'Tuesday', label: 'Út' },
        { value: 'Wednesday', label: 'St' },
        { value: 'Thursday', label: 'Čt' },
        { value: 'Friday', label: 'Pá' },
        { value: 'Saturday', label: 'So' },
        { value: 'Sunday', label: 'Ne' }
    ];
    $scope.timeUnits = [
        { value: 'seconds', label: 'sekund', factor: 1 },
        { value: 'minutes', label: 'minut', factor: 60 },
        { value: 'hours', label: 'hodin', factor: 3600 }
    ];
    $scope.shortTimeUnits = $scope.timeUnits.filter(function (unit) {
        return unit.value !== 'hours';
    });

    function errorMessage(error) {
        var requestUrl = error.config && error.config.url ? error.config.url.split('?')[0] : '';
        if (error.status === 401 || error.status === 403)
            return 'Nemáte oprávnění spravovat workflow.';
        if (error.status === 404 && /\/api\/workflows\/?$/.test(requestUrl))
            return 'Workflow API není na serveru dostupné (endpoint /api/workflows vrací 404). Je potřeba nasadit odpovídající verzi IoTAPI.';
        if (error.status === 404 && /\/api\/workflows\//.test(requestUrl))
            return 'Požadované workflow nebylo na serveru nalezeno.';
        if (error.status === 404 && /\/api\/iot_device\/?$/.test(requestUrl))
            return 'API pro načtení seznamu zařízení není na serveru dostupné.';
        if (error.status === 400 && error.data && error.data.error)
            return error.data.error;
        if (error.status === 0)
            return 'Nepodařilo se spojit se serverem.';
        if (error.data && typeof error.data === 'string')
            return error.data;
        return (error.status || '') + (error.statusText ? ' ' + error.statusText : ' Neočekávaná chyba serveru.');
    }

    function timeUnitForSeconds(seconds, allowedHours) {
        if (allowedHours && seconds >= 3600 && seconds % 3600 === 0)
            return 'hours';
        if (seconds >= 60 && seconds % 60 === 0)
            return 'minutes';
        return 'seconds';
    }

    function secondsFor(value, unit) {
        var factor = unit === 'hours' ? 3600 : (unit === 'minutes' ? 60 : 1);
        return Number(value) * factor;
    }

    function uiValueForSeconds(seconds, unit) {
        var factor = unit === 'hours' ? 3600 : (unit === 'minutes' ? 60 : 1);
        return Number(seconds || 0) / factor;
    }

    function nextConditionKey() {
        var number = 1;
        var keys = ($scope.form.definition.conditions || []).map(function (condition) {
            return condition.key;
        });
        while (keys.indexOf('condition-' + number) !== -1)
            number++;
        return 'condition-' + number;
    }

    function defaultCondition(type, key) {
        if (type === 'sample_duration') {
            return {
                key: key || nextConditionKey(),
                type: type,
                deviceCode: '',
                operator: 'greater_than',
                value: null,
                durationSeconds: 300,
                maxAgeSeconds: 180,
                _ui: { durationValue: 5, durationUnit: 'minutes' }
            };
        }
        if (type === 'sample_changed') {
            return {
                key: key || nextConditionKey(),
                type: type,
                deviceCode: '',
                direction: 'any',
                minimumDelta: 0,
                maxAgeSeconds: 120
            };
        }
        if (type === 'sample_aggregate') {
            return {
                key: key || nextConditionKey(),
                type: type,
                deviceCode: '',
                windowSeconds: 900,
                aggregate: 'average',
                operator: 'greater_than',
                value: null,
                _ui: { windowValue: 15, windowUnit: 'minutes' }
            };
        }
        if (type === 'time_window') {
            return {
                key: key || nextConditionKey(),
                type: type,
                timezone: '',
                days: [],
                from: '00:00',
                to: '23:59'
            };
        }

        return {
            key: key || nextConditionKey(),
            type: 'sample_value',
            deviceCode: '',
            operator: 'greater_than',
            value: null,
            maxAgeSeconds: 180
        };
    }

    function hydrateCondition(condition) {
        var result = angular.copy(condition || {});
        if (!result.type)
            result.type = 'sample_value';
        if (!result.key)
            result.key = nextConditionKey();

        if (result.type === 'sample_duration') {
            var durationUnit = timeUnitForSeconds(Number(result.durationSeconds || 0), false);
            result._ui = {
                durationValue: uiValueForSeconds(result.durationSeconds, durationUnit),
                durationUnit: durationUnit
            };
        }
        if (result.type === 'sample_aggregate') {
            var windowUnit = timeUnitForSeconds(Number(result.windowSeconds || 0), false);
            result._ui = {
                windowValue: uiValueForSeconds(result.windowSeconds, windowUnit),
                windowUnit: windowUnit
            };
        }
        if (result.type === 'time_window' && !angular.isArray(result.days))
            result.days = [];

        return result;
    }

    function newForm() {
        return {
            name: '',
            description: '',
            enabled: false,
            intervalValue: 1,
            intervalUnit: 'minutes',
            timezone: 'Europe/Prague',
            definition: {
                operator: 'all',
                conditions: [],
                trigger: { mode: 'on_transition', cooldownSeconds: 3600 },
                actions: []
            },
            metadata: {}
        };
    }

    function hydrateWorkflow(workflow) {
        var definition = angular.copy(workflow.definition || {});
        var intervalSeconds = Number(workflow.intervalseconds || 60);
        var intervalUnit = timeUnitForSeconds(intervalSeconds, true);

        definition.operator = definition.operator || 'all';
        definition.conditions = (definition.conditions || []).map(hydrateCondition);
        definition.actions = angular.isArray(definition.actions) ? angular.copy(definition.actions) : [];
        definition.trigger = definition.trigger || {};
        definition.trigger.mode = definition.trigger.mode || 'on_transition';
        if (typeof definition.trigger.cooldownSeconds !== 'number')
            definition.trigger.cooldownSeconds = 3600;

        return {
            name: workflow.name || '',
            description: workflow.description || '',
            enabled: !!workflow.enabled,
            intervalValue: uiValueForSeconds(intervalSeconds, intervalUnit),
            intervalUnit: intervalUnit,
            timezone: workflow.timezone || 'Europe/Prague',
            definition: definition,
            metadata: {
                next_run_at: workflow.next_run_at,
                locked_until: workflow.locked_until,
                created_at: workflow.created_at,
                updated_at: workflow.updated_at
            }
        };
    }

    function stripUi(value) {
        if (angular.isArray(value))
            return value.map(stripUi);
        if (angular.isObject(value) && !(value instanceof Date)) {
            var result = {};
            Object.keys(value).forEach(function (key) {
                if (key.charAt(0) === '_' || key.charAt(0) === '$' || typeof value[key] === 'undefined')
                    return;
                result[key] = stripUi(value[key]);
            });
            return result;
        }
        return value;
    }

    function buildDefinition() {
        var definition = stripUi(angular.copy($scope.form.definition));
        definition.operator = $scope.form.definition.operator;
        definition.trigger = stripUi(angular.copy($scope.form.definition.trigger));
        definition.conditions = ($scope.form.definition.conditions || []).map(function (condition) {
            var item = angular.copy(condition);
            if ($scope.isRangeOperator(condition)) {
                delete item.value;
            } else {
                delete item.min;
                delete item.max;
            }
            if (item.type === 'sample_duration')
                item.durationSeconds = secondsFor(condition._ui.durationValue, condition._ui.durationUnit);
            if (item.type === 'sample_aggregate')
                item.windowSeconds = secondsFor(condition._ui.windowValue, condition._ui.windowUnit);
            if (item.type === 'time_window' && !item.timezone)
                item.timezone = ($scope.form.timezone || '').trim();
            return stripUi(item);
        });
        definition.actions = ($scope.form.definition.actions || []).map(function (action) {
            var item = stripUi(angular.copy(action));
            item.type = 'create_task';
            return item;
        });
        return definition;
    }

    $scope.buildPayload = function () {
        return stripUi({
            name: ($scope.form.name || '').trim(),
            description: $scope.form.description || '',
            enabled: !!$scope.form.enabled,
            intervalSeconds: secondsFor($scope.form.intervalValue, $scope.form.intervalUnit),
            timezone: ($scope.form.timezone || '').trim(),
            definition: buildDefinition()
        });
    };

    $scope.jsonPreview = function () {
        return JSON.stringify($scope.buildPayload().definition, null, 2);
    };

    function isNumber(value) {
        return value !== null && value !== '' && typeof value !== 'undefined' && isFinite(Number(value));
    }

    function validDevice(code) {
        return ($scope.devices || []).some(function (device) {
            return device.code === code;
        });
    }

    $scope.isKnownDevice = function (code) {
        return !code || validDevice(code);
    };

    $scope.isRangeOperator = function (condition) {
        return condition.operator === 'between' || condition.operator === 'outside';
    };

    function validate() {
        var errors = [];
        var payload = $scope.buildPayload();
        var definition = payload.definition;
        var keys = {};

        if (!payload.name)
            errors.push('Název je povinný.');
        else if (payload.name.length > 200)
            errors.push('Název smí mít maximálně 200 znaků.');
        if (!isNumber($scope.form.intervalValue) || payload.intervalSeconds < 5)
            errors.push('Interval musí být číslo alespoň 5 sekund.');
        if (!payload.timezone)
            errors.push('Časová zóna je povinná.');
        if (!definition.conditions.length)
            errors.push('Workflow musí obsahovat alespoň jednu podmínku.');
        if (!definition.actions.length)
            errors.push('Workflow musí obsahovat alespoň jednu akci.');
        if (!isNumber(definition.trigger.cooldownSeconds) || Number(definition.trigger.cooldownSeconds) < 0)
            errors.push('Cooldown musí být nezáporné číslo.');

        definition.conditions.forEach(function (condition, index) {
            var prefix = 'Podmínka ' + (index + 1) + ': ';
            var supportedType = $scope.conditionTypes.some(function (type) {
                return type.value === condition.type;
            });
            if (!supportedType)
                errors.push(prefix + 'nepodporovaný typ "' + condition.type + '".');
            if (!condition.key) {
                errors.push(prefix + 'chybí key.');
            } else if (keys[condition.key]) {
                errors.push(prefix + 'key "' + condition.key + '" není unikátní.');
            } else {
                keys[condition.key] = true;
            }

            if (condition.type !== 'time_window') {
                if (!condition.deviceCode)
                    errors.push(prefix + 'vyberte zařízení.');
                else if (!validDevice(condition.deviceCode))
                    errors.push(prefix + 'DeviceCode "' + condition.deviceCode + '" neodpovídá existujícímu zařízení.');
            }

            if (condition.type === 'sample_value' || condition.type === 'sample_duration' || condition.type === 'sample_aggregate') {
                if ($scope.isRangeOperator(condition)) {
                    if (!isNumber(condition.min) || !isNumber(condition.max))
                        errors.push(prefix + 'pro ' + condition.operator + ' zadejte min a max.');
                    else if (Number(condition.min) > Number(condition.max))
                        errors.push(prefix + 'min musí být menší nebo rovno max.');
                } else if (!isNumber(condition.value)) {
                    errors.push(prefix + 'zadejte platnou hodnotu.');
                }
            }

            if (condition.type === 'sample_value' && (!isNumber(condition.maxAgeSeconds) || Number(condition.maxAgeSeconds) < 0))
                errors.push(prefix + 'maximální stáří vzorku musí být nezáporné.');
            if (condition.type === 'sample_duration') {
                if (!isNumber(condition.durationSeconds) || Number(condition.durationSeconds) < 0)
                    errors.push(prefix + 'doba platnosti nesmí být záporná.');
                if (!isNumber(condition.maxAgeSeconds) || Number(condition.maxAgeSeconds) < 0)
                    errors.push(prefix + 'maximální stáří vzorku musí být nezáporné.');
            }
            if (condition.type === 'sample_changed') {
                if (!isNumber(condition.minimumDelta) || Number(condition.minimumDelta) < 0)
                    errors.push(prefix + 'minimální změna musí být nezáporné číslo.');
                if (!isNumber(condition.maxAgeSeconds) || Number(condition.maxAgeSeconds) < 0)
                    errors.push(prefix + 'maximální stáří vzorku musí být nezáporné.');
            }
            if (condition.type === 'sample_aggregate' && (!isNumber(condition.windowSeconds) || Number(condition.windowSeconds) < 0))
                errors.push(prefix + 'agregační okno musí být nezáporné.');
            if (condition.type === 'time_window') {
                if (!condition.days || !condition.days.length)
                    errors.push(prefix + 'vyberte alespoň jeden den.');
                if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(condition.from || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(condition.to || ''))
                    errors.push(prefix + 'čas od/do musí být ve formátu HH:mm.');
            }
        });

        definition.actions.forEach(function (action, index) {
            var prefix = 'Akce ' + (index + 1) + ': ';
            if (action.type !== 'create_task')
                errors.push(prefix + 'je podporován pouze typ create_task.');
            if (!action.targetDeviceCode)
                errors.push(prefix + 'vyberte cílové zařízení.');
            else if (!validDevice(action.targetDeviceCode))
                errors.push(prefix + 'cílový DeviceCode "' + action.targetDeviceCode + '" neodpovídá existujícímu zařízení.');
            if (typeof action.command !== 'string' || !action.command.trim())
                errors.push(prefix + 'příkaz je povinný.');
        });

        return errors;
    }

    $scope.addCondition = function () {
        $scope.form.definition.conditions.push(defaultCondition('sample_value'));
    };

    $scope.changeConditionType = function (condition) {
        var index = $scope.form.definition.conditions.indexOf(condition);
        if (index === -1)
            return;
        $scope.form.definition.conditions.splice(index, 1, defaultCondition(condition.type, condition.key));
    };

    $scope.removeCondition = function (index) {
        $scope.form.definition.conditions.splice(index, 1);
    };

    $scope.moveCondition = function (index, delta) {
        var target = index + delta;
        if (target < 0 || target >= $scope.form.definition.conditions.length)
            return;
        var item = $scope.form.definition.conditions.splice(index, 1)[0];
        $scope.form.definition.conditions.splice(target, 0, item);
    };

    $scope.addAction = function () {
        $scope.form.definition.actions.push({ type: 'create_task', targetDeviceCode: '', command: '' });
    };

    $scope.removeAction = function (index) {
        $scope.form.definition.actions.splice(index, 1);
    };

    $scope.moveAction = function (index, delta) {
        var target = index + delta;
        if (target < 0 || target >= $scope.form.definition.actions.length)
            return;
        var item = $scope.form.definition.actions.splice(index, 1)[0];
        $scope.form.definition.actions.splice(target, 0, item);
    };

    $scope.toggleDay = function (condition, day) {
        condition.days = condition.days || [];
        var index = condition.days.indexOf(day);
        if (index === -1)
            condition.days.push(day);
        else
            condition.days.splice(index, 1);
    };

    $scope.conditionTypeLabel = function (type) {
        var option = $scope.conditionTypes.find(function (item) { return item.value === type; });
        return option ? option.label : type;
    };

    $scope.conditionSummary = function (condition) {
        if (condition.type === 'sample_value')
            return condition.deviceCode + ' ' + (condition.operator || '') + ' ' + ($scope.isRangeOperator(condition) ? (condition.min + ' až ' + condition.max) : condition.value);
        if (condition.type === 'sample_duration')
            return condition.deviceCode + ' ' + (condition.operator || '') + ' ' + condition.value + ' po ' + secondsFor(condition._ui.durationValue, condition._ui.durationUnit) + ' s';
        if (condition.type === 'sample_changed')
            return condition.deviceCode + ' – změna ' + condition.direction + ', delta >= ' + condition.minimumDelta;
        if (condition.type === 'sample_aggregate')
            return (condition.aggregate || '') + ' z ' + condition.deviceCode + ' v okně ' + secondsFor(condition._ui.windowValue, condition._ui.windowUnit) + ' s';
        if (condition.type === 'time_window')
            return (condition.days || []).join(', ') + ' ' + condition.from + '–' + condition.to;
        return condition.type;
    };

    function setInitialSnapshot() {
        $scope.initialSnapshot = JSON.stringify(stripUi(angular.copy($scope.form)));
    }

    $scope.isDirty = function () {
        return !!$scope.initialSnapshot && JSON.stringify(stripUi(angular.copy($scope.form))) !== $scope.initialSnapshot;
    };

    var unbindLocation = $scope.$on('$locationChangeStart', function (event) {
        if (!$scope.saved && $scope.isDirty() && !$window.confirm('Rozpracované workflow obsahuje neuložené změny. Opravdu chcete stránku opustit?'))
            event.preventDefault();
    });
    $scope.$on('$destroy', unbindLocation);

    $scope.save = function () {
        if ($scope.saving || $scope.originalDefinitionParseError)
            return;

        $scope.validationErrors = validate();
        $scope.error = null;
        if ($scope.validationErrors.length)
            return;

        $scope.saving = true;
        var payload = $scope.buildPayload();
        var request = $scope.isNew ? workflowApi.create(payload) : workflowApi.update($scope.workflowId, payload);
        request.then(function (response) {
            var status = Number(response.status);
            var isExpectedSuccess = $scope.isNew ? (status === 200 || status === 201) : status === 200;

            if (!isExpectedSuccess) {
                $scope.error = 'Server potvrdil uložení neočekávaným stavem HTTP ' + status + '. Rozpracovaná data zůstala zachována.';
                $rootScope.showtoast('error', $scope.error, 'Uložení workflow');
                return;
            }

            $scope.saved = true;
            setInitialSnapshot();
            $rootScope.showtoast('success', 'Workflow bylo uloženo.', 'Workflow');
            $location.path('/administration/workflows');
        }, function (error) {
            $scope.error = errorMessage(error);
            $rootScope.showtoast('error', $scope.error, 'Uložení workflow');
        }).finally(function () {
            $scope.saving = false;
        });
    };

    $scope.resetInvalidDefinition = function () {
        if (!$window.confirm('Nahradit neplatnou uloženou definici novou prázdnou definicí?'))
            return;
        $scope.originalDefinitionParseError = null;
        $scope.form.definition = newForm().definition;
    };

    function loadDevices() {
        return workflowApi.loadDevices().then(function (devices) {
            $scope.devices = devices;
        }, function (error) {
            $scope.deviceLoadError = errorMessage(error);
        });
    }

    function initialize() {
        $scope.form = newForm();
        var devicePromise = loadDevices();
        var workflowPromise;

        if ($scope.isNew) {
            workflowPromise = $q.when();
        } else {
            workflowPromise = workflowApi.get($scope.workflowId).then(function (workflow) {
                $scope.originalDefinitionJson = workflow.definitionjson;
                $scope.originalDefinitionParseError = workflow.definitionParseError;
                $scope.form = hydrateWorkflow(workflow);
            }, function (error) {
                $scope.error = errorMessage(error);
            });
        }

        $q.all([devicePromise, workflowPromise]).then(function () {
            $scope.$evalAsync(function () {
                if (!$scope.error) {
                    if (!$scope.form.definition.conditions.length && !$scope.originalDefinitionParseError)
                        $scope.addCondition();
                    if (!$scope.form.definition.actions.length && !$scope.originalDefinitionParseError)
                        $scope.addAction();
                    setInitialSnapshot();
                }
                $scope.loading = false;
            });
        }, function () {
            $scope.$evalAsync(function () {
                $scope.loading = false;
            });
        });
    }

    initialize();
});
