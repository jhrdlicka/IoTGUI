function parseNullableBoolean(value) {
    if (typeof value === 'boolean')
        return value;
    if (typeof value === 'number')
        return value !== 0;
    if (typeof value === 'string') {
        var normalized = value.trim().toLowerCase();
        if (normalized === 'true' || normalized === '1')
            return true;
        if (normalized === 'false' || normalized === '0')
            return false;
    }
    return null;
}

app.factory('workflowApi', function ($http, $rootScope) {
    function apiUrl(suffix) {
        return $rootScope.ApiAddress + 'api/workflows' + (suffix || '');
    }

    function parseWorkflow(item) {
        var workflow = angular.copy(item || {});
        workflow.code = workflow.code || workflow.Code || '';
        workflow.definitionjson = workflow.definitionjson || workflow.definitionJson || workflow.DefinitionJson || null;
        workflow.intervalseconds = workflow.intervalseconds || workflow.intervalSeconds || workflow.IntervalSeconds || null;
        workflow.updated_at = workflow.updated_at || workflow.updatedAt || workflow.UpdatedAt || null;
        workflow.created_at = workflow.created_at || workflow.createdAt || workflow.CreatedAt || null;
        workflow.next_run_at = workflow.next_run_at || workflow.nextRunAt || workflow.NextRunAt || null;
        workflow.locked_until = workflow.locked_until || workflow.lockedUntil || workflow.LockedUntil || null;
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

    function parseApiDateTime(value) {
        if (!value)
            return null;
        if ($rootScope.parseApiDate)
            return $rootScope.parseApiDate(value);

        var parsed = new Date(value);
        return isNaN(parsed.getTime()) ? null : parsed;
    }

    function parseJsonObject(value, fieldName) {
        var raw = value;

        for (var attempt = 0; attempt < 3; attempt++) {
            if (!raw)
                return { data: null, parseError: null };

            if (typeof raw === 'object')
                return { data: raw, parseError: null };

            if (typeof raw !== 'string')
                return { data: null, parseError: fieldName + ' není validní JSON objekt.' };

            var text = raw.trim();
            if (!text)
                return { data: null, parseError: null };

            try {
                raw = JSON.parse(text);
            } catch (error) {
                return { data: null, parseError: error.message || 'Neplatný ' + fieldName + '.' };
            }

            if (typeof raw === 'object')
                return { data: raw, parseError: null };
        }

        return { data: null, parseError: 'Příliš mnoho JSON vrstev pro ' + fieldName + '.' };
    }

    function normalizeSnapshot(snapshotJson) {
        if (!snapshotJson)
            return { data: null, parseError: null };

        var parsed = parseJsonObject(snapshotJson, 'snapshot_json');
        if (!parsed.data)
            return parsed.data === null && !parsed.parseError
                ? { data: null, parseError: null }
                : { data: null, parseError: parsed.parseError || 'Snapshot neobsahuje JSON objekt.' };

        var raw = parsed.data;

        var conditions = raw.Conditions || raw.conditions || [];
        if (!angular.isArray(conditions))
            conditions = [];

        var snapshotResult = typeof raw.Result !== 'undefined' && raw.Result !== null
            ? raw.Result
            : raw.result;

        return {
            data: {
                result: parseNullableBoolean(snapshotResult),
                evaluatedAtUtc: raw.EvaluatedAtUtc || raw.evaluatedAtUtc || null,
                wouldCreateAction: typeof raw.WouldCreateAction !== 'undefined' ? !!raw.WouldCreateAction : !!raw.wouldCreateAction,
                conditions: conditions.map(function (condition) {
                    return {
                        key: condition.Key || condition.key || '',
                        type: condition.Type || condition.type || '',
                        result: parseNullableBoolean(typeof condition.Result !== 'undefined' ? condition.Result : condition.result),
                        reason: condition.Reason || condition.reason || null,
                        value: typeof condition.Value !== 'undefined' ? condition.Value : (typeof condition.value !== 'undefined' ? condition.value : null),
                        previousValue: typeof condition.PreviousValue !== 'undefined' ? condition.PreviousValue : (typeof condition.previousValue !== 'undefined' ? condition.previousValue : null),
                        sampleId: typeof condition.SampleId !== 'undefined' ? condition.SampleId : (typeof condition.sampleId !== 'undefined' ? condition.sampleId : null),
                        sampleTimestampUtc: condition.SampleTimestampUtc || condition.sampleTimestampUtc || null,
                        state: condition.State || condition.state || null
                    };
                })
            },
            parseError: null
        };
    }

    function normalizeRun(rawRun) {
        var run = angular.copy(rawRun || {});
        run.workflowid = run.workflowid || run.workflowId || run.WorkflowId || null;
        run.started_at = run.started_at || run.startedAt || run.StartedAt || null;
        run.finished_at = run.finished_at || run.finishedAt || run.FinishedAt || null;
        run.condition_result = parseNullableBoolean(
            typeof run.condition_result !== 'undefined' ? run.condition_result :
            (typeof run.conditionResult !== 'undefined' ? run.conditionResult :
            (typeof run.ConditionResult !== 'undefined' ? run.ConditionResult : null)));
        run.snapshot_json = run.snapshot_json || run.snapshotJson || run.SnapshotJson || null;
        run.error_message = run.error_message || run.errorMessage || run.ErrorMessage || null;
        run.created_task_id = typeof run.created_task_id !== 'undefined' ? run.created_task_id : (typeof run.createdTaskId !== 'undefined' ? run.createdTaskId : null);

        var snapshot = normalizeSnapshot(run.snapshot_json);
        run.snapshot = snapshot.data;
        run.snapshotParseError = snapshot.parseError;
        if (run.condition_result === null && run.snapshot && run.snapshot.result !== null)
            run.condition_result = run.snapshot.result;
        run.startedAt = parseApiDateTime(run.started_at);
        run.finishedAt = parseApiDateTime(run.finished_at);
        run.status = (run.status || run.Status || '').toString().trim().toUpperCase();

        return run;
    }

    function normalizeState(rawState) {
        var state = angular.copy(rawState || {});
        state.workflowid = state.workflowid || state.workflowId || state.WorkflowId || null;
        state.node_key = state.node_key || state.nodeKey || state.NodeKey || '';
        state.last_result = parseNullableBoolean(
            typeof state.last_result !== 'undefined' ? state.last_result :
            (typeof state.lastResult !== 'undefined' ? state.lastResult :
            (typeof state.LastResult !== 'undefined' ? state.LastResult : null)));
        state.condition_since = state.condition_since || state.conditionSince || state.ConditionSince || null;
        state.last_action_at = state.last_action_at || state.lastActionAt || state.LastActionAt || null;
        state.last_sample_id = typeof state.last_sample_id !== 'undefined' ? state.last_sample_id : (typeof state.lastSampleId !== 'undefined' ? state.lastSampleId : null);
        state.last_sample_value = typeof state.last_sample_value !== 'undefined' ? state.last_sample_value : (typeof state.lastSampleValue !== 'undefined' ? state.lastSampleValue : null);
        state.last_sample_at = state.last_sample_at || state.lastSampleAt || state.LastSampleAt || null;
        state.state_json = state.state_json || state.stateJson || state.StateJson || null;
        state.updated_at = state.updated_at || state.updatedAt || state.UpdatedAt || null;

        state.updatedAt = parseApiDateTime(state.updated_at);
        state.conditionSince = parseApiDateTime(state.condition_since);
        state.lastActionAt = parseApiDateTime(state.last_action_at);
        state.lastSampleAt = parseApiDateTime(state.last_sample_at);

        state.state = null;
        state.stateParseError = null;
        if (state.state_json) {
            var parsedState = parseJsonObject(state.state_json, 'state_json');
            state.state = parsedState.data;
            state.stateParseError = parsedState.parseError;
        }

        return state;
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
        evaluate: function (id) {
            return $http({
                method: 'POST',
                url: apiUrl('/' + id + '/evaluate'),
                headers: { 'Content-Type': 'application/json' },
                withCredentials: true,
                data: { dryRun: true }
            });
        },
        normalize: parseWorkflow,
        clone: function (id, payload) {
            return $http({
                method: 'POST',
                url: apiUrl('/' + id + '/clone'),
                headers: { 'Content-Type': 'application/json' },
                withCredentials: true,
                data: payload
            });
        },
        exportConfiguration: function (id) {
            return $http({
                method: 'POST',
                url: apiUrl('/' + id + '/export'),
                withCredentials: true,
                responseType: 'blob'
            });
        },
        importConfiguration: function (code) {
            return $http({
                method: 'POST',
                url: apiUrl('/import/' + encodeURIComponent(code)),
                withCredentials: true
            }).then(function (response) {
                var data = response.data || {};
                if (data.workflow)
                    data.workflow = parseWorkflow(data.workflow);
                return response;
            });
        },
        listRuns: function (workflowId, take, filters, timeoutPromise) {
            filters = filters || {};
            var params = { take: take };
            var statusFilter = filters.onlyActionCreated ? 'ACTION_CREATED' : (filters.status || 'all');
            var resultFilter = filters.result || 'all';
            if (statusFilter !== 'all')
                params.status = statusFilter;
            if (resultFilter !== 'all')
                params.conditionResult = resultFilter;
            if (filters.from)
                params.from = filters.from instanceof Date ? filters.from.toISOString() : filters.from;
            if (filters.to)
                params.to = filters.to instanceof Date ? filters.to.toISOString() : filters.to;

            return $http({
                method: 'GET',
                url: apiUrl('/' + workflowId + '/runs'),
                params: params,
                withCredentials: true,
                timeout: timeoutPromise
            }).then(function (response) {
                var runs = angular.isArray(response.data) ? response.data : [];
                return runs.map(normalizeRun);
            });
        },
        getState: function (workflowId, timeoutPromise) {
            return $http({
                method: 'GET',
                url: apiUrl('/' + workflowId + '/state'),
                withCredentials: true,
                timeout: timeoutPromise
            }).then(function (response) {
                var states = angular.isArray(response.data) ? response.data : [];
                return states.map(normalizeState);
            });
        },
        getTask: function (taskId, timeoutPromise) {
            return $http({
                method: 'GET',
                url: $rootScope.ApiAddress + 'api/iot_task/' + taskId,
                withCredentials: true,
                timeout: timeoutPromise
            }).then(function (response) {
                return response.data || null;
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
        parse: parseWorkflow,
        normalizeRun: normalizeRun,
        normalizeState: normalizeState,
        normalizeSnapshot: normalizeSnapshot
    };
});

app.directive('workflowDevicePicker', function () {
    return {
        restrict: 'E',
        require: 'ngModel',
        scope: {
            devices: '=',
            ngChange: '&?'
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

            function notifyChanged() {
                if (scope.ngChange)
                    scope.ngChange();
            }

            scope.change = function () {
                ngModel.$setViewValue(scope.search);
                scope.open = true;
                notifyChanged();
            };

            scope.select = function (device) {
                scope.search = device.code;
                ngModel.$setViewValue(device.code);
                scope.open = false;
                notifyChanged();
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

app.controller('workflowListController', function ($scope, $rootScope, $location, $q, $window, workflowApi, guialert) {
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
    $scope.exchangeError = null;
    $scope.exchangeRetryWorkflow = null;
    $scope.exchangeDiagnostic = null;

    $scope.cloneDialog = {
        open: false,
        sourceWorkflow: null,
        sourceDefinitionWarning: null,
        saving: false,
        backendError: null,
        validationErrors: [],
        fieldErrors: {},
        form: {
            name: ''
        }
    };

    $scope.importDialog = {
        open: false,
        code: '',
        saving: false,
        error: null,
        diagnostic: null
    };


    function normalizeText(value) {
        return (value || '').toString().trim();
    }

    function getWorkflowInfo(workflow) {
        var definition = workflow && workflow.definition ? workflow.definition : {};
        var conditions = angular.isArray(definition.conditions) ? definition.conditions : [];
        var actions = angular.isArray(definition.actions) ? definition.actions : [];

        var firstDeviceCondition = null;
        for (var k = 0; k < conditions.length; k++) {
            if (normalizeText(conditions[k].deviceCode)) {
                firstDeviceCondition = conditions[k];
                break;
            }
        }

        var firstDurationCondition = null;
        for (var i = 0; i < conditions.length; i++) {
            if (conditions[i].type === 'sample_duration') {
                firstDurationCondition = conditions[i];
                break;
            }
        }

        var firstAction = actions.length ? actions[0] : null;
        var firstCreateTaskAction = null;
        var firstCreateTaskActionIndex = -1;
        for (var j = 0; j < actions.length; j++) {
            if (actions[j].type === 'create_task') {
                firstCreateTaskAction = actions[j];
                firstCreateTaskActionIndex = j;
                break;
            }
        }

        return {
            conditions: conditions,
            actions: actions,
            firstDeviceCondition: firstDeviceCondition,
            firstDurationCondition: firstDurationCondition,
            firstAction: firstAction,
            firstCreateTaskAction: firstCreateTaskAction,
            firstCreateTaskActionIndex: firstCreateTaskActionIndex
        };
    }

    $scope.workflowCount = function (workflow, property) {
        return workflow.definition && angular.isArray(workflow.definition[property]) ? workflow.definition[property].length : 0;
    };

    $scope.workflowSourceDevice = function (workflow) {
        var info = getWorkflowInfo(workflow);
        return info.firstDeviceCondition && info.firstDeviceCondition.deviceCode ? info.firstDeviceCondition.deviceCode : '-';
    };

    $scope.workflowDuration = function (workflow) {
        var info = getWorkflowInfo(workflow);
        return info.firstDurationCondition && typeof info.firstDurationCondition.durationSeconds !== 'undefined' ? info.firstDurationCondition.durationSeconds : '-';
    };

    $scope.workflowTargetDevice = function (workflow) {
        var info = getWorkflowInfo(workflow);
        return info.firstCreateTaskAction && info.firstCreateTaskAction.targetDeviceCode ? info.firstCreateTaskAction.targetDeviceCode : '-';
    };

    $scope.workflowCommand = function (workflow) {
        var info = getWorkflowInfo(workflow);
        return info.firstCreateTaskAction && info.firstCreateTaskAction.command ? info.firstCreateTaskAction.command : '-';
    };

    $scope.filteredWorkflows = function () {
        var search = (($scope.filters && $scope.filters.searchText) || '').toLowerCase().trim();
        var stateFilter = ($scope.filters && $scope.filters.stateFilter) || 'all';

        return $scope.workflows.filter(function (workflow) {
            var name = (workflow.name || '').toLowerCase();
            var description = (workflow.description || '').toLowerCase();
            var sourceDevice = ($scope.workflowSourceDevice(workflow) || '').toLowerCase();
            var targetDevice = ($scope.workflowTargetDevice(workflow) || '').toLowerCase();
            var command = ($scope.workflowCommand(workflow) || '').toLowerCase();

            var matchesSearch = !search ||
                name.indexOf(search) !== -1 ||
                description.indexOf(search) !== -1 ||
                sourceDevice.indexOf(search) !== -1 ||
                targetDevice.indexOf(search) !== -1 ||
                command.indexOf(search) !== -1;

            var matchesState = stateFilter === 'all' ||
                (stateFilter === 'enabled' && workflow.enabled) ||
                (stateFilter === 'disabled' && !workflow.enabled);
            return matchesSearch && matchesState;
        });
    };

    function errorMessage(error) {
        if (!error)
            return 'Neznámá chyba serveru.';
        if (error.status === 401 || error.status === 403)
            return 'Nemáte oprávnění provést tuto administrativní operaci.';
        if (error.status === 404)
            return 'Požadovaná workflow nebyla nalezena.';
        if (error.data && error.data.error)
            return error.data.error;
        if (error.data && typeof error.data === 'string')
            return error.data;
        if (error.data && (error.data.title || error.data.detail))
            return error.data.detail || error.data.title;
        if (error.status === 0)
            return 'Nepodařilo se spojit se serverem.';
        return (error.status || '') + (error.statusText ? ' ' + error.statusText : ' Neočekávaná chyba serveru.');
    }

    function showError(error, title) {
        $scope.error = errorMessage(error);
        $rootScope.showtoast('error', $scope.error, title || 'Workflow');
    }

    function parseWorkflowIdFromResponse(response) {
        var data = response ? response.data : null;
        if (!data || typeof data !== 'object')
            return null;

        return data.id || data.Id || data.workflowId || data.workflowid || null;
    }

    function buildCloneName(sourceWorkflow) {
        var sourceName = normalizeText(sourceWorkflow && sourceWorkflow.name);
        if (!sourceName)
            sourceName = 'Workflow';

        return sourceName + ' (Klon)';
    }

    function resetCloneDialog(sourceWorkflow) {
        var sourceDefinitionWarning = null;
        if (sourceWorkflow.definitionParseError)
            sourceDefinitionWarning = 'Zdrojová workflow má neplatný definitionjson. Klonování může selhat, dokud nebude zdroj opraven.';

        $scope.cloneDialog = {
            open: true,
            sourceWorkflow: sourceWorkflow,
            sourceDefinitionWarning: sourceDefinitionWarning,
            saving: false,
            backendError: null,
            validationErrors: [],
            fieldErrors: {},
            form: {
                name: buildCloneName(sourceWorkflow)
            }
        };
    }

    function addCloneFieldError(state, field, message) {
        state.validationErrors.push(message);
        if (!state.fieldErrors[field])
            state.fieldErrors[field] = [];
        state.fieldErrors[field].push(message);
    }

    function validateCloneForm() {
        var state = { validationErrors: [], fieldErrors: {} };
        var form = $scope.cloneDialog.form;

        if (!normalizeText(form.name))
            addCloneFieldError(state, 'name', 'Název klonu je povinný.');

        $scope.cloneDialog.validationErrors = state.validationErrors;
        $scope.cloneDialog.fieldErrors = state.fieldErrors;
        return state.validationErrors.length === 0;
    }

    function buildClonePayload(sourceWorkflow) {
        var form = $scope.cloneDialog.form;
        var workflowInfo = getWorkflowInfo(sourceWorkflow);
        var sourceCode = normalizeText(sourceWorkflow.code || sourceWorkflow.Code);
        var cloneCode = sourceCode ? (sourceCode + '.KLON') : ('WORKFLOW.' + String(sourceWorkflow.id) + '.KLON');
        var payload = {
            code: cloneCode,
            name: normalizeText(form.name),
            enabled: !!sourceWorkflow.enabled
        };

        if (workflowInfo.conditions.length && normalizeText(workflowInfo.conditions[0].key))
            payload.conditionKey = normalizeText(workflowInfo.conditions[0].key);

        if (workflowInfo.actions.length)
            payload.actionIndex = 0;

        return payload;
    }

    $scope.hasCloneFieldError = function (field) {
        return !!($scope.cloneDialog.fieldErrors[field] && $scope.cloneDialog.fieldErrors[field].length);
    };

    $scope.getCloneFieldError = function (field) {
        return $scope.hasCloneFieldError(field) ? $scope.cloneDialog.fieldErrors[field][0] : null;
    };

    $scope.openCloneDialog = function (workflow) {
        resetCloneDialog(workflow);
    };

    $scope.closeCloneDialog = function () {
        if ($scope.cloneDialog.saving)
            return;
        $scope.cloneDialog.open = false;
    };

    $scope.submitClone = function () {
        if ($scope.cloneDialog.saving)
            return;

        $scope.cloneDialog.backendError = null;
        if (!validateCloneForm())
            return;

        var sourceWorkflow = $scope.cloneDialog.sourceWorkflow;
        var payload = buildClonePayload(sourceWorkflow);

        $scope.cloneDialog.saving = true;
        workflowApi.clone(sourceWorkflow.id, payload).then(function (response) {
            var status = Number(response.status);
            if (status !== 201)
                return $q.reject({ status: status, statusText: 'Neočekávaný stav při vytvoření klonu workflow.' });

            var createdId = parseWorkflowIdFromResponse(response);
            if (!createdId)
                return $q.reject({ status: 201, statusText: 'Server nevrátil ID nové instance workflow.' });

            return workflowApi.get(createdId).then(function (createdWorkflow) {
                var exists = false;
                for (var i = 0; i < $scope.workflows.length; i++) {
                    if ($scope.workflows[i].id === createdWorkflow.id) {
                        $scope.workflows[i] = createdWorkflow;
                        exists = true;
                        break;
                    }
                }

                if (!exists)
                    $scope.workflows.unshift(createdWorkflow);

                $scope.cloneDialog.open = false;
                $rootScope.showtoast('success', 'Workflow bylo úspěšně naklonováno.', 'Klonování workflow');
                $location.path('/administration/workflows/' + createdWorkflow.id + '/edit');
            });
        }, function (error) {
            $scope.cloneDialog.backendError = errorMessage(error);
        }).finally(function () {
            $scope.cloneDialog.saving = false;
        });
    };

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
        request.then(function (response) {
            if (Number(response.status) !== 204)
                throw { status: response.status, statusText: 'Neočekávaný stav při změně aktivace workflow.' };

            return workflowApi.get(workflow.id).then(function (updatedWorkflow) {
                var index = -1;
                for (var i = 0; i < $scope.workflows.length; i++) {
                    if ($scope.workflows[i].id === workflow.id) {
                        index = i;
                        break;
                    }
                }

                if (index !== -1)
                    $scope.workflows.splice(index, 1, updatedWorkflow);
                $rootScope.showtoast('success', updatedWorkflow.enabled ? 'Workflow byla aktivována.' : 'Workflow byla deaktivována.', 'Workflow');
            });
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

    function workflowCode(workflow) {
        return normalizeText(workflow && (workflow.code || workflow.Code));
    }

    function serverDiagnostic(error) {
        if (!error)
            return null;
        if (error.data && error.data.error)
            return error.data.error;
        if (error.data && error.data.detail)
            return error.data.detail;
        if (error.data && typeof error.data === 'string')
            return error.data;
        return error.statusText || null;
    }

    $scope.exportConfiguration = function (workflow) {
        if ($scope.busyId)
            return;

        $scope.exchangeError = null;
        $scope.exchangeRetryWorkflow = null;
        $scope.exchangeDiagnostic = null;
        var code = workflowCode(workflow);
        $scope.busyId = workflow.id;
        workflowApi.exportConfiguration(workflow.id).then(function (response) {
            var filename = code ? (code + '.json') : 'Workflow.json';
            var disposition = response.headers && response.headers('content-disposition');
            if (disposition) {
                var filenameMatch = disposition.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
                if (filenameMatch)
                    filename = decodeURIComponent(filenameMatch[1] || filenameMatch[2]);
            }

            var blob = response.data instanceof $window.Blob
                ? response.data
                : new $window.Blob([response.data], { type: 'application/json;charset=utf-8' });

            var returnedCode = filename.replace(/\.json$/i, '');

            function downloadFallback(validatedFilename, validatedBlob) {
                var url = $window.URL.createObjectURL(validatedBlob);
                var link = $window.document.createElement('a');
                link.href = url;
                link.download = validatedFilename;
                $window.document.body.appendChild(link);
                link.click();
                $window.document.body.removeChild(link);
                $window.URL.revokeObjectURL(url);
            }

            function saveExportBlob(validatedBlob, validatedFilename, validatedCode) {
                if (typeof $window.showSaveFilePicker === 'function') {
                    $window.showSaveFilePicker({
                        suggestedName: validatedFilename,
                        types: [{
                            description: 'Workflow JSON',
                            accept: { 'application/json': ['.json'] }
                        }]
                    }).then(function (fileHandle) {
                        return fileHandle.createWritable().then(function (writable) {
                            return writable.write(validatedBlob).then(function () {
                                return writable.close();
                            });
                        });
                    }).then(function () {
                        $rootScope.showtoast('success', 'Workflow ' + validatedCode + ' byl uložen jako ' + validatedFilename, 'Workflow export');
                    }, function (saveError) {
                        if (saveError && saveError.name === 'AbortError')
                            return;

                        $scope.exchangeDiagnostic = serverDiagnostic(saveError);
                        downloadFallback(validatedFilename, validatedBlob);
                        $rootScope.showtoast('warning', 'Zápis přes výběr souboru selhal; soubor byl stažen klasicky.', 'Workflow export');
                    });
                } else {
                    downloadFallback(validatedFilename, validatedBlob);
                    $rootScope.showtoast('success', 'Workflow ' + validatedCode + ' byl exportován. Soubor: ' + validatedFilename, 'Workflow export');
                }
            }

            var reader = new $window.FileReader();
            reader.onload = function () {
                try {
                    var parsed = JSON.parse(reader.result);
                    if (!parsed || typeof parsed !== 'object' || !parsed.code || !parsed.name || typeof parsed.definition === 'undefined') {
                        $scope.$applyAsync(function () {
                            $scope.exchangeError = 'Server vrátil starý nebo neplatný exportní payload místo konfigurace workflow.';
                            $scope.exchangeRetryWorkflow = workflow;
                            $rootScope.showtoast('error', $scope.exchangeError, 'Workflow export');
                        });
                        return;
                    }

                    saveExportBlob(blob, filename, returnedCode);
                } catch (parseError) {
                    $scope.$applyAsync(function () {
                        $scope.exchangeError = 'Export se nepodařil: server vrátil neplatný JSON soubor.';
                        $scope.exchangeRetryWorkflow = workflow;
                        $rootScope.showtoast('error', $scope.exchangeError, 'Workflow export');
                    });
                }
            };
            reader.onerror = function () {
                $scope.$applyAsync(function () {
                    $scope.exchangeError = 'Export se nepodařil: odpověď souboru nebylo možné přečíst.';
                    $scope.exchangeRetryWorkflow = workflow;
                    $rootScope.showtoast('error', $scope.exchangeError, 'Workflow export');
                });
            };
            reader.readAsText(blob);
        }, function (error) {
            if (error.status === 404) {
                $scope.workflows = $scope.workflows.filter(function (item) { return item.id !== workflow.id; });
                $scope.exchangeError = 'Workflow již neexistuje; byl odstraněn ze seznamu.';
            } else if (error.status === 400) {
                $scope.exchangeError = errorMessage(error);
            } else if (error.status === 0) {
                $scope.exchangeError = 'Server pro export workflow není dostupný.';
            } else {
                $scope.exchangeError = 'Export workflow se nepodařil.';
                $scope.exchangeDiagnostic = serverDiagnostic(error);
            }
            $scope.exchangeRetryWorkflow = workflow;
            $rootScope.showtoast('error', $scope.exchangeError, 'Export workflow');
        }).finally(function () {
            $scope.busyId = null;
        });
    };

    $scope.openImportDialog = function () {
        if ($scope.busyId)
            return;

        $scope.importDialog = {
            open: true,
            code: '',
            saving: false,
            error: null,
            diagnostic: null
        };
    };

    $scope.closeImportDialog = function () {
        if ($scope.importDialog.saving)
            return;
        $scope.importDialog.open = false;
    };

    $scope.submitImport = function () {
        if ($scope.importDialog.saving)
            return;

        var code = normalizeText($scope.importDialog.code);
        $scope.importDialog.error = null;
        $scope.importDialog.diagnostic = null;

        if (!code) {
            $scope.importDialog.error = 'Zadejte kód workflow.';
            return;
        }
        if (code.length > 100) {
            $scope.importDialog.error = 'Kód workflow smí mít maximálně 100 znaků.';
            return;
        }
        if (!/^[A-Za-z0-9_.-]+$/.test(code)) {
            $scope.importDialog.error = 'Kód workflow může obsahovat pouze ASCII písmena, číslice, tečku, podtržítko a pomlčku.';
            return;
        }

        $scope.importDialog.saving = true;
        $scope.busyId = 'import';
        workflowApi.importConfiguration(code).then(function (response) {
            var data = response.data || {};
            var importedWorkflow = data.workflow ? workflowApi.normalize(data.workflow) : null;
            if (importedWorkflow) {
                var found = false;
                for (var i = 0; i < $scope.workflows.length; i++) {
                    if (String($scope.workflows[i].id) === String(importedWorkflow.id)) {
                        $scope.workflows[i] = importedWorkflow;
                        found = true;
                        break;
                    }
                }
                if (!found)
                    $scope.workflows.unshift(importedWorkflow);
            }

            $scope.importDialog.open = false;
            $rootScope.showtoast('success', 'Workflow ' + code + ' byl importován.', 'Workflow import');
        }, function (error) {
            if (error.status === 404)
                $scope.importDialog.error = 'Soubor ' + code + '.json nebyl nalezen ve workflow konfiguračním adresáři.';
            else if (error.status === 400)
                $scope.importDialog.error = errorMessage(error);
            else if (error.status === 409)
                $scope.importDialog.error = errorMessage(error) || 'Konflikt workflow code.';
            else if (error.status === 0)
                $scope.importDialog.error = 'Server pro import workflow není dostupný.';
            else {
                $scope.importDialog.error = 'Import workflow se nepodařil.';
                $scope.importDialog.diagnostic = serverDiagnostic(error);
            }
        }).finally(function () {
            $scope.importDialog.saving = false;
            $scope.busyId = null;
        });
    };

    $scope.edit = function (workflow) {
        $location.path('/administration/workflows/' + workflow.id + '/edit');
    };

    $scope.monitor = function (workflow) {
        $location.path('/administration/workflows/' + workflow.id + '/monitoring');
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
    $scope.evaluating = false;
    $scope.activating = false;
    $scope.deactivating = false;
    $scope.error = null;
    $scope.validationErrors = [];
    $scope.fieldErrors = {};
    $scope.showValidationErrors = false;
    $scope.devices = [];
    $scope.deviceLoadError = null;
    $scope.originalDefinitionJson = null;
    $scope.initialSnapshot = null;
    $scope.saved = false;
    $scope.serverEnabled = false;
    $scope.verification = {
        loading: false,
        error: null,
        result: null,
        fingerprint: null,
        stale: false
    };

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
        { value: 'minimum', label: 'Minimum' },
        { value: 'max', label: 'Maximum' },
        { value: 'maximum', label: 'Maximum' },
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
            code: '',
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
        var intervalSeconds = Number(workflow.intervalseconds || workflow.intervalSeconds || 60);
        var intervalUnit = timeUnitForSeconds(intervalSeconds, true);

        definition.operator = definition.operator || 'all';
        definition.conditions = (definition.conditions || []).map(hydrateCondition);
        definition.actions = angular.isArray(definition.actions) ? angular.copy(definition.actions) : [];
        definition.trigger = definition.trigger || {};
        definition.trigger.mode = definition.trigger.mode || 'on_transition';
        if (typeof definition.trigger.cooldownSeconds !== 'number')
            definition.trigger.cooldownSeconds = 3600;

        return {
            code: workflow.code || workflow.Code || '',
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
            code: ($scope.form.code || '').trim(),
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

    function isIntegerNumber(value) {
        return isNumber(value) && Number(value) % 1 === 0;
    }

    function addValidationError(state, field, message) {
        state.messages.push(message);
        if (!field)
            return;

        if (!state.fieldErrors[field])
            state.fieldErrors[field] = [];
        state.fieldErrors[field].push(message);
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

    $scope.hasFieldError = function (field) {
        return !!($scope.fieldErrors[field] && $scope.fieldErrors[field].length);
    };

    $scope.getFieldError = function (field) {
        return $scope.hasFieldError(field) ? $scope.fieldErrors[field][0] : null;
    };

    $scope.revalidateField = function () {
        if (!$scope.showValidationErrors)
            return;
        var validation = validate();
        $scope.validationErrors = validation.messages;
        $scope.fieldErrors = validation.fieldErrors;
    };

    function validate() {
        var payload = $scope.buildPayload();
        var definition = payload.definition;
        var state = { messages: [], fieldErrors: {} };
        var keys = {};
        var supportedConditionTypes = ['sample_value', 'sample_duration', 'sample_changed', 'sample_aggregate', 'time_window'];
        var supportedOperators = ['equals', 'not_equals', 'less_than', 'less_than_or_equal', 'greater_than', 'greater_than_or_equal', 'between', 'outside'];
        var supportedTriggerModes = ['on_transition', 'while_true'];
        var supportedDirection = ['any', 'rising', 'falling'];
        var supportedAggregates = ['average', 'minimum', 'min', 'maximum', 'max', 'sum'];

        if (!payload.code)
            addValidationError(state, 'code', 'Kód workflow je povinný.');
        else if (payload.code.length > 100)
            addValidationError(state, 'code', 'Kód workflow smí mít maximálně 100 znaků.');
        else if (!/^[A-Za-z0-9_.-]+$/.test(payload.code))
            addValidationError(state, 'code', 'Kód workflow může obsahovat pouze ASCII písmena, číslice, tečku, podtržítko a pomlčku.');

        if (!payload.name)
            addValidationError(state, 'name', 'Název je povinný.');
        else if (payload.name.length > 200)
            addValidationError(state, 'name', 'Název smí mít maximálně 200 znaků.');

        if (!isIntegerNumber(payload.intervalSeconds) || payload.intervalSeconds < 5)
            addValidationError(state, 'intervalValue', 'Interval musí být celé číslo alespoň 5 sekund.');

        if (!payload.timezone)
            addValidationError(state, 'timezone', 'Časová zóna je povinná.');

        if (['all', 'any'].indexOf(definition.operator) === -1)
            addValidationError(state, 'definition.operator', 'Složení podmínek musí být all nebo any.');

        if (!definition.conditions.length)
            addValidationError(state, 'definition.conditions', 'Workflow musí obsahovat alespoň jednu podmínku.');

        if (!definition.actions.length)
            addValidationError(state, 'definition.actions', 'Workflow musí obsahovat alespoň jednu akci.');

        if (supportedTriggerModes.indexOf(definition.trigger.mode) === -1)
            addValidationError(state, 'definition.trigger.mode', 'Režim triggeru musí být on_transition nebo while_true.');

        if (!isIntegerNumber(definition.trigger.cooldownSeconds) || Number(definition.trigger.cooldownSeconds) < 0)
            addValidationError(state, 'definition.trigger.cooldownSeconds', 'Cooldown musí být celé nezáporné číslo.');

        definition.conditions.forEach(function (condition, index) {
            var prefix = 'Podmínka ' + (index + 1) + ': ';
            var keyPath = 'conditions.' + index + '.key';
            var typePath = 'conditions.' + index + '.type';

            if (supportedConditionTypes.indexOf(condition.type) === -1)
                addValidationError(state, typePath, prefix + 'nepodporovaný typ "' + condition.type + '".');

            if (!condition.key || !condition.key.trim()) {
                addValidationError(state, keyPath, prefix + 'chybí key.');
            } else {
                var normalizedKey = condition.key.trim().toLowerCase();
                if (keys[normalizedKey])
                    addValidationError(state, keyPath, prefix + 'key "' + condition.key + '" není unikátní (bez rozlišení velikosti písmen).');
                else
                    keys[normalizedKey] = true;
            }

            if (condition.type !== 'time_window') {
                if (!condition.deviceCode)
                    addValidationError(state, 'conditions.' + index + '.deviceCode', prefix + 'vyberte zařízení.');
                else if (!validDevice(condition.deviceCode))
                    addValidationError(state, 'conditions.' + index + '.deviceCode', prefix + 'DeviceCode "' + condition.deviceCode + '" neodpovídá existujícímu zařízení.');
            }

            if (condition.type === 'sample_value' || condition.type === 'sample_duration' || condition.type === 'sample_aggregate') {
                if (supportedOperators.indexOf(condition.operator) === -1) {
                    addValidationError(state, 'conditions.' + index + '.operator', prefix + 'má nepodporovaný operátor.');
                } else if ($scope.isRangeOperator(condition)) {
                    if (!isNumber(condition.min) || !isNumber(condition.max))
                        addValidationError(state, 'conditions.' + index + '.minmax', prefix + 'pro ' + condition.operator + ' zadejte min a max.');
                    else if (Number(condition.min) > Number(condition.max))
                        addValidationError(state, 'conditions.' + index + '.minmax', prefix + 'min musí být menší nebo rovno max.');
                } else if (!isNumber(condition.value)) {
                    addValidationError(state, 'conditions.' + index + '.value', prefix + 'zadejte platnou hodnotu.');
                }
            }

            if (condition.type === 'sample_value' && typeof condition.maxAgeSeconds !== 'undefined' && condition.maxAgeSeconds !== null && condition.maxAgeSeconds !== '') {
                if (!isIntegerNumber(condition.maxAgeSeconds) || Number(condition.maxAgeSeconds) < 0)
                    addValidationError(state, 'conditions.' + index + '.maxAgeSeconds', prefix + 'maximální stáří vzorku musí být celé nezáporné číslo.');
            }

            if (condition.type === 'sample_duration') {
                if (!isIntegerNumber(condition.durationSeconds) || Number(condition.durationSeconds) < 1)
                    addValidationError(state, 'conditions.' + index + '.durationSeconds', prefix + 'doba platnosti musí být celé číslo alespoň 1 sekunda.');
                if (typeof condition.maxAgeSeconds !== 'undefined' && condition.maxAgeSeconds !== null && condition.maxAgeSeconds !== '' && (!isIntegerNumber(condition.maxAgeSeconds) || Number(condition.maxAgeSeconds) < 0))
                    addValidationError(state, 'conditions.' + index + '.maxAgeSeconds', prefix + 'maximální stáří vzorku musí být celé nezáporné číslo.');
            }

            if (condition.type === 'sample_changed') {
                if (supportedDirection.indexOf(condition.direction) === -1)
                    addValidationError(state, 'conditions.' + index + '.direction', prefix + 'směr změny musí být any, rising nebo falling.');
                if (!isNumber(condition.minimumDelta))
                    addValidationError(state, 'conditions.' + index + '.minimumDelta', prefix + 'minimální změna je povinná.');
                if (typeof condition.maxAgeSeconds !== 'undefined' && condition.maxAgeSeconds !== null && condition.maxAgeSeconds !== '' && (!isIntegerNumber(condition.maxAgeSeconds) || Number(condition.maxAgeSeconds) < 0))
                    addValidationError(state, 'conditions.' + index + '.maxAgeSeconds', prefix + 'maximální stáří vzorku musí být celé nezáporné číslo.');
            }

            if (condition.type === 'sample_aggregate') {
                if (supportedAggregates.indexOf(String(condition.aggregate || '').toLowerCase()) === -1)
                    addValidationError(state, 'conditions.' + index + '.aggregate', prefix + 'agregace musí být average, min/minimum, max/maximum nebo sum.');
                if (!isIntegerNumber(condition.windowSeconds) || Number(condition.windowSeconds) < 1)
                    addValidationError(state, 'conditions.' + index + '.windowSeconds', prefix + 'agregační okno musí být celé číslo alespoň 1 sekunda.');
            }

            if (condition.type === 'time_window') {
                if (!condition.days || !condition.days.length)
                    addValidationError(state, 'conditions.' + index + '.days', prefix + 'vyberte alespoň jeden den.');
                if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(condition.from || ''))
                    addValidationError(state, 'conditions.' + index + '.from', prefix + 'čas Od musí být ve formátu HH:mm.');
                if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(condition.to || ''))
                    addValidationError(state, 'conditions.' + index + '.to', prefix + 'čas Do musí být ve formátu HH:mm.');
            }
        });

        definition.actions.forEach(function (action, index) {
            var prefix = 'Akce ' + (index + 1) + ': ';
            if (action.type !== 'create_task')
                addValidationError(state, 'actions.' + index + '.type', prefix + 'je podporován pouze typ create_task.');
            if (!action.targetDeviceCode)
                addValidationError(state, 'actions.' + index + '.targetDeviceCode', prefix + 'vyberte cílové zařízení.');
            else if (!validDevice(action.targetDeviceCode))
                addValidationError(state, 'actions.' + index + '.targetDeviceCode', prefix + 'cílový DeviceCode "' + action.targetDeviceCode + '" neodpovídá existujícímu zařízení.');
            if (typeof action.command !== 'string' || !action.command.trim())
                addValidationError(state, 'actions.' + index + '.command', prefix + 'příkaz je povinný.');
        });

        return state;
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

    function getFingerprint() {
        if ($scope.form && $scope.form.metadata && $scope.form.metadata.updated_at)
            return 'updated_at:' + String($scope.form.metadata.updated_at);

        return $scope.form ? 'snapshot:' + JSON.stringify(stripUi(angular.copy($scope.form))) : null;
    }

    function invalidateVerification() {
        if ($scope.verification.result || $scope.verification.fingerprint)
            $scope.verification.stale = true;
    }

    function setValidationState(validationResult) {
        $scope.validationErrors = validationResult.messages;
        $scope.fieldErrors = validationResult.fieldErrors;
    }

    function validateBeforeSubmit() {
        var validationResult = validate();
        $scope.showValidationErrors = true;
        setValidationState(validationResult);
        return validationResult.messages.length === 0;
    }

    function parseWorkflowIdFromResponse(response) {
        var data = response ? response.data : null;
        if (!data || typeof data !== 'object')
            return null;

        return data.id || data.Id || data.workflowId || data.workflowid || null;
    }

    function refreshWorkflow(workflowId) {
        return workflowApi.get(workflowId).then(function (workflow) {
            $scope.originalDefinitionJson = workflow.definitionjson;
            $scope.originalDefinitionParseError = workflow.definitionParseError;
            $scope.form = hydrateWorkflow(workflow);
            $scope.saved = true;
            $scope.isNew = false;
            $scope.workflowId = workflow.id;
            $scope.serverEnabled = !!workflow.enabled;
            setInitialSnapshot();
            return workflow;
        });
    }

    function saveWorkflow(options) {
        options = options || {};
        var payload = $scope.buildPayload();
        if (typeof options.forceEnabledValue === 'boolean')
            payload.enabled = options.forceEnabledValue;

        $scope.saving = true;
        $scope.error = null;

        var request = $scope.isNew ? workflowApi.create(payload) : workflowApi.update($scope.workflowId, payload);
        return request.then(function (response) {
            var status = Number(response.status);
            var isExpectedSuccess = $scope.isNew ? (status === 200 || status === 201) : status === 200;
            if (!isExpectedSuccess)
                return $q.reject({ status: status, statusText: 'Neočekávaný stav při uložení workflow.' });

            var createdId = parseWorkflowIdFromResponse(response);
            var targetId = $scope.workflowId || createdId;
            if (!targetId)
                return $q.reject({ status: status, statusText: 'Server nevrátil ID uložené workflow.' });

            if ($scope.isNew)
                $location.path('/administration/workflows/' + targetId + '/edit').replace();

            return refreshWorkflow(targetId).then(function (workflow) {
                invalidateVerification();
                if (!options.silentSuccess)
                    $rootScope.showtoast('success', 'Workflow bylo uloženo.', options.successTitle || 'Uložení workflow');
                return workflow;
            });
        }, function (error) {
            $scope.error = errorMessage(error);
            $rootScope.showtoast('error', $scope.error, options.errorTitle || 'Uložení workflow');
            return $q.reject(error);
        }).finally(function () {
            $scope.saving = false;
        });
    }

    function verificationErrorMessage(error) {
        var base = errorMessage(error);
        if (error && error.data && error.data.error)
            return base + ' Detail: ' + error.data.error;
        if (error && error.data && typeof error.data === 'string')
            return base + ' Detail: ' + error.data;
        return base;
    }

    function canRunMutation() {
        return !$scope.loading && !$scope.saving && !$scope.evaluating && !$scope.activating && !$scope.deactivating;
    }

    $scope.isDirty = function () {
        return !!$scope.initialSnapshot && JSON.stringify(stripUi(angular.copy($scope.form))) !== $scope.initialSnapshot;
    };

    $scope.workflowStateLabel = function () {
        if (!$scope.workflowId)
            return 'Koncept';
        return $scope.form.enabled ? 'Aktivní' : 'Vypnuto';
    };

    $scope.workflowStateClass = function () {
        if (!$scope.workflowId)
            return 'label-info';
        return $scope.form.enabled ? 'label-success' : 'label-default';
    };

    $scope.verificationStateLabel = function () {
        if ($scope.verification.loading)
            return 'Ověřuje se';
        if ($scope.verification.error)
            return 'Ověření selhalo';
        if (!$scope.verification.result)
            return 'Neověřeno';
        if ($scope.verification.stale)
            return 'Neaktuální';
        return 'Ověřeno';
    };

    $scope.verificationStateClass = function () {
        if ($scope.verification.loading)
            return 'label-info';
        if ($scope.verification.error)
            return 'label-danger';
        if (!$scope.verification.result)
            return 'label-default';
        if ($scope.verification.stale)
            return 'label-warning';
        return 'label-success';
    };

    $scope.evaluationResultLabel = function (result) {
        if (result === true)
            return 'SPLNĚNO';
        if (result === false)
            return 'NESPLNĚNO';
        return 'NEZNÁMÉ';
    };

    $scope.evaluationResultClass = function (result) {
        if (result === true)
            return 'label-success';
        if (result === false)
            return 'label-danger';
        return 'label-warning';
    };

    $scope.canEvaluate = function () {
        return canRunMutation() && !$scope.originalDefinitionParseError;
    };

    $scope.canActivate = function () {
        return canRunMutation() &&
            !!$scope.workflowId &&
            !$scope.form.enabled &&
            !$scope.isDirty() &&
            !!$scope.verification.result &&
            !$scope.verification.error &&
            !$scope.verification.stale &&
            $scope.verification.fingerprint === getFingerprint();
    };

    $scope.canDeactivate = function () {
        return canRunMutation() && !!$scope.workflowId && !!$scope.form.enabled && !$scope.isDirty();
    };

    var unbindLocation = $scope.$on('$locationChangeStart', function (event) {
        if (!$scope.saved && $scope.isDirty() && !$window.confirm('Rozpracované workflow obsahuje neuložené změny. Opravdu chcete stránku opustit?'))
            event.preventDefault();
    });
    $scope.$on('$destroy', unbindLocation);

    $scope.$watch(function () {
        return $scope.form ? JSON.stringify(stripUi(angular.copy($scope.form))) : '';
    }, function (newValue, oldValue) {
        if (typeof oldValue === 'undefined' || newValue === oldValue)
            return;

        invalidateVerification();
        $scope.revalidateField();
    });

    $scope.save = function () {
        if (!canRunMutation() || $scope.originalDefinitionParseError)
            return;

        if (!validateBeforeSubmit())
            return;

        saveWorkflow({ successTitle: 'Uložení workflow', errorTitle: 'Uložení workflow' });
    };

    $scope.evaluateWorkflow = function () {
        if (!$scope.canEvaluate())
            return;

        if (!validateBeforeSubmit())
            return;

        var savePromise = $q.when();
        var keepDisabled = !$scope.serverEnabled;

        if ($scope.form.enabled && keepDisabled && !$window.confirm('Workflow je nyní vypnutá. Pro ověření bude uložena jako vypnutá verze. Pokračovat?'))
            return;

        if ($scope.workflowId && $scope.serverEnabled && $scope.isDirty() && !$window.confirm('Workflow je aktivní. Pro ověření je nutné uložit aktuální změny, aktivní stav zůstane zachován. Pokračovat?'))
            return;

        if (!$scope.workflowId || $scope.isDirty()) {
            savePromise = saveWorkflow({
                forceEnabledValue: $scope.serverEnabled ? true : false,
                silentSuccess: true,
                successTitle: 'Příprava ověření',
                errorTitle: 'Příprava ověření'
            });
        }

        $scope.evaluating = true;
        $scope.verification.loading = true;
        $scope.verification.error = null;
        $scope.verification.result = null;
        $scope.verification.fingerprint = null;

        savePromise.then(function () {
            return workflowApi.evaluate($scope.workflowId);
        }).then(function (response) {
            $scope.verification.result = response.data || {};
            if (!angular.isArray($scope.verification.result.conditions))
                $scope.verification.result.conditions = [];
            $scope.verification.fingerprint = getFingerprint();
            $scope.verification.stale = false;
            $rootScope.showtoast('success', 'Workflow bylo úspěšně ověřeno.', 'Ověření workflow');
        }, function (error) {
            $scope.verification.result = null;
            $scope.verification.fingerprint = null;
            $scope.verification.stale = false;
            $scope.verification.error = verificationErrorMessage(error);
            $rootScope.showtoast('error', $scope.verification.error, 'Ověření workflow');
        }).finally(function () {
            $scope.evaluating = false;
            $scope.verification.loading = false;
        });
    };

    $scope.activateWorkflow = function () {
        if (!$scope.canActivate()) {
            $rootScope.showtoast('warning', 'Aktivace vyžaduje uloženou a ověřenou aktuální verzi bez neuložených změn.', 'Aktivace workflow');
            return;
        }

        var intervalSeconds = secondsFor($scope.form.intervalValue, $scope.form.intervalUnit);
        var confirmText = 'Aktivovat workflow "' + ($scope.form.name || '') + '"? Aktivní workflow bude vyhodnocována každých ' + intervalSeconds + ' sekund a při splnění může vytvořit úkol.';
        if (!$window.confirm(confirmText))
            return;

        $scope.activating = true;
        workflowApi.enable($scope.workflowId).then(function (response) {
            if (Number(response.status) !== 204)
                return $q.reject({ status: response.status, statusText: 'Neočekávaný stav při aktivaci workflow.' });

            return refreshWorkflow($scope.workflowId).then(function () {
                $scope.verification.fingerprint = getFingerprint();
                $scope.verification.stale = false;
                $rootScope.showtoast('success', 'Workflow byla aktivována.', 'Aktivace workflow');
            });
        }, function (error) {
            $scope.error = errorMessage(error);
            $rootScope.showtoast('error', $scope.error, 'Aktivace workflow');
        }).finally(function () {
            $scope.activating = false;
        });
    };

    $scope.deactivateWorkflow = function () {
        if (!$scope.canDeactivate())
            return;

        if (!$window.confirm('Deaktivovat workflow "' + ($scope.form.name || '') + '"?'))
            return;

        $scope.deactivating = true;
        workflowApi.disable($scope.workflowId).then(function (response) {
            if (Number(response.status) !== 204)
                return $q.reject({ status: response.status, statusText: 'Neočekávaný stav při deaktivaci workflow.' });

            return refreshWorkflow($scope.workflowId).then(function () {
                $scope.verification.fingerprint = getFingerprint();
                $scope.verification.stale = false;
                $rootScope.showtoast('success', 'Workflow byla deaktivována.', 'Deaktivace workflow');
            });
        }, function (error) {
            $scope.error = errorMessage(error);
            $rootScope.showtoast('error', $scope.error, 'Deaktivace workflow');
        }).finally(function () {
            $scope.deactivating = false;
        });
    };

    $scope.resetInvalidDefinition = function () {
        if (!$window.confirm('Nahradit neplatnou uloženou definici novou prázdnou definicí?'))
            return;
        $scope.originalDefinitionParseError = null;
        $scope.form.definition = newForm().definition;
        invalidateVerification();
        $scope.revalidateField();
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
            $scope.serverEnabled = false;
            workflowPromise = $q.when();
        } else {
            workflowPromise = refreshWorkflow($scope.workflowId).catch(function (error) {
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

app.controller('workflowRunMonitoringController', function ($scope, $rootScope, $routeParams, $location, $q, $interval, $timeout, $window, workflowApi, serverUpdateHub, model_iot_sample, model_iot_task, model_iot_device, model_ker_reference, model_ker_reftab) {
    $scope.packageName = 'workflowRunMonitoringController';
    $scope.controllerName = $scope.packageName;

    $scope.workflows = [];
    $scope.selectedWorkflowId = $routeParams.workflowId ? Number($routeParams.workflowId) : null;
    $scope.selectedWorkflow = null;
    $scope.loadingWorkflows = true;
    $scope.loadingData = false;
    $scope.refreshing = false;
    $scope.lastSuccessfulLoadAt = null;
    $scope.fatalError = null;
    $scope.runsError = null;
    $scope.stateError = null;
    $scope.fatalUnauthorized = false;
    $scope.workflowMissing = false;

    $scope.takeOptions = [25, 50, 100, 200, 500, 1000, 5000];
    $scope.take = 50;
    $scope.autoRefreshEnabled = false;
    $scope.autoRefreshSeconds = 15;

    $scope.statusOptions = [
        { value: 'all', label: 'Všechny stavy' },
        { value: 'RUNNING', label: 'RUNNING' },
        { value: 'EVALUATED', label: 'EVALUATED' },
        { value: 'NO_ACTION', label: 'NO_ACTION' },
        { value: 'ACTION_CREATED', label: 'ACTION_CREATED' },
        { value: 'FAILED', label: 'FAILED' }
    ];
    $scope.filters = {
        search: '',
        status: 'all',
        result: 'all',
        onlyActionCreated: false,
        from: null,
        to: null
    };
    $scope.signalRStatus = 'Připojování';

    $scope.resultOptions = [
        { value: 'all', label: 'Všechny výsledky' },
        { value: 'true', label: 'SPLNĚNO' },
        { value: 'false', label: 'NESPLNĚNO' },
        { value: 'unknown', label: 'NEZNÁMÉ' }
    ];

    $scope.runs = [];
    $scope.visibleRuns = [];
    $scope.states = [];
    $scope.selectedRun = null;
    $scope.showRawSnapshot = false;
    $scope.taskDetail = { loading: false, error: null, data: null };
    $scope.now = new Date();

    var activeRequestNonce = 0;
    var activeRunsCancel = null;
    var activeStateCancel = null;
    var signalRRunHandler = null;
    var signalRStateHandler = null;
    var signalRWorkflowHandler = null;

    function normalizeWorkflowId(workflowId) {
        var parsedId = Number(workflowId);
        return isNaN(parsedId) ? null : parsedId;
    }

    function hasWorkflowById(workflowId) {
        var normalizedWorkflowId = normalizeWorkflowId(workflowId);
        if (normalizedWorkflowId === null)
            return false;

        for (var i = 0; i < $scope.workflows.length; i++) {
            if (normalizeWorkflowId($scope.workflows[i].id) === normalizedWorkflowId)
                return true;
        }

        return false;
    }

    function setSelectedWorkflow() {
        var selected = null;
        var normalizedSelectedId = normalizeWorkflowId($scope.selectedWorkflowId);
        for (var i = 0; i < $scope.workflows.length; i++) {
            if (normalizeWorkflowId($scope.workflows[i].id) === normalizedSelectedId) {
                selected = $scope.workflows[i];
                break;
            }
        }
        $scope.selectedWorkflow = selected;
    }

    function clearFatalState() {
        $scope.fatalError = null;
        $scope.fatalUnauthorized = false;
        $scope.workflowMissing = false;
    }

    function parseFilterDate(value) {
        if (!value)
            return null;
        if (Object.prototype.toString.call(value) === '[object Date]')
            return isNaN(value.getTime()) ? null : value;

        var parsed = new Date(value);
        if (isNaN(parsed.getTime()))
            return null;
        return parsed;
    }

    function errorMessage(error) {
        if (!error)
            return 'Neznámá chyba.';
        if (error.status === 401 || error.status === 403)
            return 'Nemáte oprávnění zobrazit monitoring workflow.';
        if (error.status === 404)
            return 'Workflow nebyla nalezena.';
        if (error.status === 0 || error.status === -1)
            return 'Nepodařilo se spojit se serverem.';
        if (error.data && error.data.error)
            return error.data.error;
        if (error.data && typeof error.data === 'string')
            return error.data;
        return (error.status || '') + (error.statusText ? ' ' + error.statusText : ' Neočekávaná chyba serveru.');
    }

    function isCancelled(error) {
        return !!error && error.status === -1;
    }

    function cancelActiveRequests() {
        if (activeRunsCancel)
            activeRunsCancel.resolve();
        if (activeStateCancel)
            activeStateCancel.resolve();
        activeRunsCancel = null;
        activeStateCancel = null;
    }

    function onAuthFailure() {
        $scope.fatalUnauthorized = true;
        $scope.fatalError = 'Nemáte oprávnění zobrazit monitoring workflow.';
        $scope.autoRefreshEnabled = false;
    }

    function updateTaskDetailForSelectedRun() {
        if (!$scope.selectedRun || !$scope.selectedRun.created_task_id)
            return;

        $scope.selectedRun.taskUnavailable = false;
        $scope.taskDetail = { loading: true, error: null, data: null };
        workflowApi.getTask($scope.selectedRun.created_task_id).then(function (task) {
            $scope.taskDetail.data = task;
            $scope.selectedRun.taskUnavailable = false;
        }, function (error) {
            if (error.status === 404) {
                $scope.taskDetail.error = 'Vytvořený task (ID ' + $scope.selectedRun.created_task_id + ') není dostupný.';
                $scope.selectedRun.taskUnavailable = true;
            }
            else {
                $scope.taskDetail.error = errorMessage(error);
            }
        }).finally(function () {
            $scope.taskDetail.loading = false;
        });
    }

    function applyLoadedRuns(runs) {
        $scope.runs = runs;
        $scope.updateFilteredRuns();
        if ($scope.selectedRun) {
            var existing = null;
            for (var i = 0; i < runs.length; i++) {
                if (runs[i].id === $scope.selectedRun.id) {
                    existing = runs[i];
                    break;
                }
            }
            $scope.selectedRun = existing;
            if ($scope.selectedRun)
                updateTaskDetailForSelectedRun();
        }
    }

    $scope.loadMonitoring = function (options) {
        options = options || {};
        if (!$scope.selectedWorkflowId || $scope.fatalUnauthorized)
            return;

        clearFatalState();
        $scope.runsError = null;
        $scope.stateError = null;
        $scope.refreshing = true;
        if (options.initial || !$scope.runs.length)
            $scope.loadingData = true;

        cancelActiveRequests();
        activeRunsCancel = $q.defer();
        activeStateCancel = $q.defer();
        activeRequestNonce++;
        var requestNonce = activeRequestNonce;

        var runsDone = false;
        var stateDone = false;
        var anySuccess = false;

        function finalizeBranch() {
            if (!runsDone || !stateDone)
                return;

            if (requestNonce !== activeRequestNonce)
                return;

            if (anySuccess)
                $scope.lastSuccessfulLoadAt = new Date();

            $scope.refreshing = false;
            $scope.loadingData = false;
            activeRunsCancel = null;
            activeStateCancel = null;
        }

        workflowApi.listRuns($scope.selectedWorkflowId, $scope.take, $scope.filters, activeRunsCancel.promise).then(function (runs) {
            if (requestNonce !== activeRequestNonce)
                return;
            anySuccess = true;
            applyLoadedRuns(runs);
        }, function (error) {
            if (requestNonce !== activeRequestNonce || isCancelled(error))
                return;

            if (error.status === 401 || error.status === 403) {
                onAuthFailure();
            } else if (error.status === 404) {
                $scope.workflowMissing = true;
                $scope.fatalError = 'Workflow již neexistuje.';
                $scope.runs = [];
            } else {
                $scope.runsError = errorMessage(error);
            }
        }).finally(function () {
            if (requestNonce !== activeRequestNonce)
                return;
            runsDone = true;
            finalizeBranch();
        });

        workflowApi.getState($scope.selectedWorkflowId, activeStateCancel.promise).then(function (states) {
            if (requestNonce !== activeRequestNonce)
                return;
            anySuccess = true;
            $scope.states = states;
        }, function (error) {
            if (requestNonce !== activeRequestNonce || isCancelled(error))
                return;

            if (error.status === 401 || error.status === 403) {
                onAuthFailure();
            } else if (error.status === 404) {
                $scope.workflowMissing = true;
                $scope.fatalError = 'Workflow již neexistuje.';
                $scope.states = [];
            } else {
                $scope.stateError = errorMessage(error);
            }
        }).finally(function () {
            if (requestNonce !== activeRequestNonce)
                return;
            stateDone = true;
            finalizeBranch();
        });
    };

    $scope.reloadWorkflowList = function () {
        $scope.loadingWorkflows = true;
        workflowApi.list().then(function (workflows) {
            $scope.workflows = workflows;

            if (!workflows.length) {
                $scope.selectedWorkflowId = null;
                $scope.selectedWorkflow = null;
                $scope.runs = [];
                $scope.states = [];
                return;
            }

            if (!hasWorkflowById($scope.selectedWorkflowId))
                $scope.selectedWorkflowId = normalizeWorkflowId(workflows[0].id);
            else
                $scope.selectedWorkflowId = normalizeWorkflowId($scope.selectedWorkflowId);

            setSelectedWorkflow();
            if ($scope.selectedWorkflowId !== null)
                $scope.loadMonitoring({ initial: true });
        }, function (error) {
            if (error.status === 401 || error.status === 403)
                onAuthFailure();
            else
                $scope.fatalError = errorMessage(error);
        }).finally(function () {
            $scope.loadingWorkflows = false;
        });
    };

    function resetFilters() {
        $scope.filters.search = '';
        $scope.filters.status = 'all';
        $scope.filters.result = 'all';
        $scope.filters.onlyActionCreated = false;
        $scope.filters.from = null;
        $scope.filters.to = null;
    }

    $scope.onWorkflowChanged = function (workflowId) {
        var normalizedWorkflowId = normalizeWorkflowId(typeof workflowId === 'undefined' ? $scope.selectedWorkflowId : workflowId);
        if (normalizedWorkflowId === null)
            return;

        $scope.selectedWorkflowId = normalizedWorkflowId;
        resetFilters();
        setSelectedWorkflow();
        $scope.selectedRun = null;
        $scope.taskDetail = { loading: false, error: null, data: null };
        $scope.runs = [];
        $scope.states = [];
        $scope.fatalError = null;
        $scope.workflowMissing = false;
        $scope.loadMonitoring({ initial: true });
    };

    $scope.workflowEnabledLabel = function () {
        if (!$scope.selectedWorkflow)
            return '-';
        return $scope.selectedWorkflow.enabled ? 'Aktivní' : 'Vypnuto';
    };

    $scope.workflowEnabledClass = function () {
        if (!$scope.selectedWorkflow)
            return 'label-default';
        return $scope.selectedWorkflow.enabled ? 'label-success' : 'label-default';
    };

    $scope.resultLabel = function (value) {
        if (value === true)
            return 'SPLNĚNO';
        if (value === false)
            return 'NESPLNĚNO';
        return 'NEZNÁMÉ';
    };

    $scope.resultClass = function (value) {
        if (value === true)
            return 'label-success';
        if (value === false)
            return 'label-danger';
        return 'label-warning';
    };

    $scope.statusLabel = function (status) {
        var map = {
            RUNNING: 'Probíhá',
            EVALUATED: 'Vyhodnoceno',
            NO_ACTION: 'Bez akce',
            ACTION_CREATED: 'Akce vytvořena',
            FAILED: 'Selhalo'
        };
        return map[status] || status || 'Neznámý';
    };

    $scope.statusClass = function (status, run) {
        if (status === 'FAILED')
            return 'label-danger';
        if (status === 'ACTION_CREATED')
            return run && run.taskUnavailable ? 'label-warning' : 'label-success';
        if (status === 'RUNNING')
            return 'label-info';
        if (status === 'NO_ACTION')
            return 'label-warning';
        return 'label-default';
    };

    $scope.conditionResultForRun = function (run) {
        if (!run)
            return null;

        var snapshotResult = null;
        if (run.snapshot && typeof run.snapshot.result !== 'undefined')
            snapshotResult = parseNullableBoolean(run.snapshot.result);

        var conditionResult = null;
        if (typeof run.condition_result !== 'undefined')
            conditionResult = parseNullableBoolean(run.condition_result);

        if (snapshotResult !== null)
            return snapshotResult;
        if (conditionResult !== null)
            return conditionResult;
        return null;
    };

    $scope.actionText = function (run) {
        if (!run)
            return '-';
        if (run.status === 'ACTION_CREATED')
            return run.created_task_id ? 'Vytvořena' : 'Nekonzistentní';
        if (run.status === 'NO_ACTION')
            return 'Potlačena';
        if (run.status === 'FAILED')
            return 'Selhala';
        if (run.status === 'RUNNING')
            return 'Čeká';
        return 'Nevznikla';
    };

    $scope.durationText = function (run) {
        if (!run || !run.startedAt)
            return '-';

        var end = run.finishedAt;
        var running = false;
        if (!end && run.status === 'RUNNING') {
            end = $scope.now;
            running = true;
        }

        if (!end)
            return '-';

        var diffSeconds = Math.max(0, Math.floor((end.getTime() - run.startedAt.getTime()) / 1000));
        var minutes = Math.floor(diffSeconds / 60);
        var seconds = diffSeconds % 60;
        var text = minutes > 0 ? (minutes + ' m ' + seconds + ' s') : (diffSeconds + ' s');
        return running ? ('Probíhá ' + text) : text;
    };

    $scope.lastRun = function () {
        return $scope.runs.length ? $scope.runs[0] : null;
    };

    $scope.hasActionCreatedWarning = function (run) {
        return run && run.status === 'ACTION_CREATED' && !run.created_task_id;
    };

    $scope.getWorkflowNodeState = function () {
        for (var i = 0; i < $scope.states.length; i++) {
            if ($scope.states[i].node_key === '__workflow')
                return $scope.states[i];
        }
        return null;
    };

    $scope.getConditionNodeStates = function () {
        return $scope.states.filter(function (state) {
            return state.node_key !== '__workflow';
        });
    };

    $scope.clearFilters = function () {
        resetFilters();
        $scope.loadMonitoring({ initial: true });
    };

    $scope.onServerFilterChanged = function () {
        $scope.loadMonitoring({ initial: true });
    };

    $scope.updateFilteredRuns = function () {
        if (!angular.isArray($scope.runs) || !$scope.runs.length) {
            $scope.visibleRuns = [];
            return;
        }

        var filters = $scope.filters || {};
        var search = (filters.search || '').toString().trim().toLowerCase();
        var statusFilter = (filters.status || 'all').toString().trim().toUpperCase();
        var resultFilter = (filters.result || 'all').toString().trim().toLowerCase();
        var fromDate = parseFilterDate(filters.from);
        var toDate = parseFilterDate(filters.to);

        $scope.visibleRuns = $scope.runs.filter(function (run) {
            if (!run)
                return false;

            var runStatus = (run.status || '').toString().trim().toUpperCase();
            if (statusFilter !== 'ALL' && runStatus !== statusFilter)
                return false;

            var result = $scope.conditionResultForRun(run);
            if (resultFilter === 'true' && result !== true)
                return false;
            if (resultFilter === 'false' && result !== false)
                return false;
            if (resultFilter === 'unknown' && result !== null)
                return false;

            if (filters.onlyActionCreated && runStatus !== 'ACTION_CREATED')
                return false;
            if (fromDate && (!run.startedAt || run.startedAt < fromDate))
                return false;
            if (toDate && (!run.startedAt || run.startedAt > toDate))
                return false;

            if (search) {
                var searchable = [run.id, runStatus, run.created_task_id, run.error_message, run.started_at, run.finished_at, $scope.actionText(run)].join(' ').toLowerCase();
                if (searchable.indexOf(search) === -1)
                    return false;
            }

            return true;
        });

        $scope.debugMonitoring = {
            rawCount: $scope.runs.length,
            visibleCount: $scope.visibleRuns.length,
            filters: angular.copy($scope.filters),
            results: $scope.runs.slice(0, 5).map(function (run) {
                return {
                    id: run.id,
                    status: run.status,
                    conditionResult: run.condition_result,
                    snapshotResult: run.snapshot && run.snapshot.result,
                    resolvedResult: $scope.conditionResultForRun(run)
                };
            })
        };
        console.debug('[WorkflowMonitoring] filtered runs', $scope.debugMonitoring);
    };

    $scope.filteredRuns = function () {
        return $scope.visibleRuns;
    };

    $scope.hasTimeFilterOutsideLoadedRange = function () {
        if (!$scope.runs.length || $scope.take >= 5000)
            return false;

        var fromDate = parseFilterDate($scope.filters.from);
        var toDate = parseFilterDate($scope.filters.to);
        if (!fromDate && !toDate)
            return false;

        var minDate = null;
        var maxDate = null;
        for (var i = 0; i < $scope.runs.length; i++) {
            var startedAt = $scope.runs[i].startedAt;
            if (!startedAt)
                continue;
            if (!minDate || startedAt < minDate)
                minDate = startedAt;
            if (!maxDate || startedAt > maxDate)
                maxDate = startedAt;
        }

        if (!minDate || !maxDate)
            return false;

        if (fromDate && fromDate < minDate)
            return true;
        if (toDate && toDate > maxDate)
            return true;

        return false;
    };

    $scope.increaseTake = function () {
        if ($scope.take >= 5000)
            return;
        if ($scope.take < 50)
            $scope.take = 50;
        else if ($scope.take < 100)
            $scope.take = 100;
        else if ($scope.take < 200)
            $scope.take = 200;
        else if ($scope.take < 500)
            $scope.take = 500;
        else if ($scope.take < 1000)
            $scope.take = 1000;
        else
            $scope.take = 5000;
        $scope.loadMonitoring({ initial: true });
    };

    $scope.openRunDetail = function (run) {
        $scope.selectedRun = run;
        $scope.showRawSnapshot = false;
        $scope.taskDetail = { loading: false, error: null, data: null };
        updateTaskDetailForSelectedRun();

        $timeout(function () {
            var closeButton = $window.document.getElementById('workflow-run-detail-close');
            if (closeButton)
                closeButton.focus();
        }, 0);
    };

    $scope.closeRunDetail = function () {
        $scope.selectedRun = null;
        $scope.showRawSnapshot = false;
    };

    $scope.toggleRawSnapshot = function () {
        $scope.showRawSnapshot = !$scope.showRawSnapshot;
    };

    function onWindowKeydown(event) {
        if (event.keyCode === 27 && $scope.selectedRun) {
            $scope.$applyAsync(function () {
                $scope.closeRunDetail();
            });
        }
    }

    angular.element($window).on('keydown', onWindowKeydown);

    var clockTimer = $interval(function () {
        $scope.now = new Date();
    }, 1000);

    function parseSignalRMessage(message) {
        if (typeof message !== 'string')
            return message || null;
        try {
            return JSON.parse(message);
        } catch (error) {
            return null;
        }
    }

    function initializeSignalRUpdates() {
        if (!$rootScope.serverUpdateHub)
            return;

        $rootScope.serverUpdateHub.init();
        var connection = $rootScope.serverUpdateHub.connection;
        if (!connection)
            return;

        $scope.signalRStatus = connection.state === signalR.HubConnectionState.Connected ? 'Připojeno' : 'Připojování';
        connection.off("iot_workflow_run");
        connection.off("iot_workflow_state");
        connection.off("iot_workflow");

        signalRRunHandler = function (message) {
            parseSignalRMessage(message);
            if (!$scope.selectedWorkflowId || $scope.fatalUnauthorized)
                return;
            $scope.$applyAsync(function () {
                $scope.loadMonitoring({ background: true });
            });
        };

        signalRStateHandler = function (message) {
            var signal = parseSignalRMessage(message);
            if (signal && typeof signal.id !== 'undefined' && Number(signal.id) !== Number($scope.selectedWorkflowId))
                return;
            if (!$scope.selectedWorkflowId || $scope.fatalUnauthorized)
                return;
            $scope.$applyAsync(function () {
                workflowApi.getState($scope.selectedWorkflowId).then(function (states) {
                    $scope.states = states;
                }, function (error) {
                    if (error.status === 401 || error.status === 403)
                        onAuthFailure();
                    else
                        $scope.stateError = errorMessage(error);
                });
            });
        };

        signalRWorkflowHandler = function () {
            $scope.$applyAsync(function () {
                $scope.reloadWorkflowList();
            });
        };

        connection.on("iot_workflow_run", signalRRunHandler);
        connection.on("iot_workflow_state", signalRStateHandler);
        connection.on("iot_workflow", signalRWorkflowHandler);
    }

    $scope.$on('$destroy', function () {
        cancelActiveRequests();
        $interval.cancel(clockTimer);
        angular.element($window).off('keydown', onWindowKeydown);

        var connection = $rootScope.serverUpdateHub && $rootScope.serverUpdateHub.connection;
        if (connection) {
            if (signalRRunHandler)
                connection.off("iot_workflow_run", signalRRunHandler);
            if (signalRStateHandler)
                connection.off("iot_workflow_state", signalRStateHandler);
            if (signalRWorkflowHandler)
                connection.off("iot_workflow", signalRWorkflowHandler);
        }
    });

    initializeSignalRUpdates();

    if (typeof $scope.reloadWorkflowList === 'function')
        $scope.reloadWorkflowList();
});
