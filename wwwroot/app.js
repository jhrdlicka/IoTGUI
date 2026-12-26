"use strict";

var app = angular.module('myApp', ['ngRoute', 'ngCookies', 'ui.bootstrap']);

app.run(function ($rootScope, $cookies, $http, $window, $locale, $q) {
    $rootScope.run = { packageName: 'run' };
    var myscope = $rootScope.run;

    $rootScope.apiConfigurationReady = $q.defer();
    $rootScope.serverUpdateHubInit = false;

    // register multiline lists and initiate multiline structures
    $rootScope.lastlistid = 0;
    $rootScope.selectedRowsIndexes = [];

    $rootScope.caleventlistid = 1;
    $rootScope.gcaleventlistid = 2;
    $rootScope.customerlistid = 3;
    $rootScope.customerselectlistid = 4;
    $rootScope.orderlistid = 5;
    $rootScope.orderselectlistid = 6;
    $rootScope.invoicelistid = 7;
    $rootScope.invoiceselectlistid = 8;
    $rootScope.paymentlistid = 9;
    $rootScope.paymentselectlistid = 10;
    $rootScope.reftablistid = 11;
    $rootScope.reftabselectlistid = 12;
    $rootScope.referencelistid = 13;
    $rootScope.referenceselectlistid = 14;

    for (var i = 1; i <= 14; i++) {
        $rootScope.selectedRowsIndexes[i] = [];
    }

    // shared parameters
    $rootScope.dateFormat = 'dd.MM.yyyy';
    $rootScope.timeFormat = 'HH:mm';
    $rootScope.precisetimeFormat = 'HH:mm:ss.sss';
    $rootScope.datetimeFormat = 'dd.MM.yyyy HH:mm';
    $rootScope.dateOptions = { startingDay: 1 };

    $rootScope.parseApiDate = function (pValue) {
        if (!pValue)
            return null;

        if (pValue instanceof Date)
            return pValue;

        var lValue = pValue;
        if (typeof lValue === 'string') {
            lValue = lValue.trim();
            if (!lValue)
                return null;

            var lIsoMatch = lValue.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?([zZ]|[+\-]\d{2}:\d{2})?$/);
            if (lIsoMatch) {
                var lDatePart = lIsoMatch[1];
                var lTimePart = lIsoMatch[2];
                var lFraction = lIsoMatch[3] || "";
                var lTimezone = lIsoMatch[4] || "Z";

                if (lTimezone === "z")
                    lTimezone = "Z";

                var lMilliseconds = "";
                if (lFraction.length > 0)
                    lMilliseconds = "." + (lFraction + "000").slice(0, 3);

                lValue = lDatePart + "T" + lTimePart + lMilliseconds + lTimezone;
            }
            else if (!/(Z|[+\-]\d{2}:\d{2})$/i.test(lValue)) {
                lValue += "Z";
            }
        }

        var lDate = new Date(lValue);
        if (isNaN(lDate.getTime())) {
            console.warn('Invalid API date value', pValue);
            return null;
        }

        return lDate;
    };

    $locale.NUMBER_FORMATS.GROUP_SEP = " ";
    $locale.NUMBER_FORMATS.DECIMAL_SEP = ",";

    // pagination defaults
    $rootScope.itemsPerPage = 20; 
    $rootScope.maxSize = 5; //Number of pager buttons to show

    var _authData = JSON.parse(localStorage.getItem('iotgui_auth') || 'null');
    $rootScope.isAuthorized = !!(_authData && _authData.expires > Date.now());

    console.log('IsAuthorized (localStorage)', $rootScope.isAuthorized);

    function _storeAuth() {
        var expires = Date.now() + (30 * 24 * 60 * 60 * 1000);
        localStorage.setItem('iotgui_auth', JSON.stringify({ expires: expires }));
        $rootScope.isAuthorized = true;
        console.log('IsAuthorized (IoTAPI session verified)', true);
    }

    $rootScope.dateCheckClick = function (pOldValue) {
        var lToday = new Date();
        if (pOldValue)
            return null;
        else
            return lToday;
    }

    // read environment configuration data
    $http({
        method: 'GET',
        url: '/api/Configuration/ConfigurationData'
    }).then(function successCallback(response) {
        $rootScope.ApiAddress = response.data.ApiAddress;
        console.log('ApiAddress', $rootScope.ApiAddress);
        $rootScope.CLIENT_ID = response.data.CLIENT_ID;
        $rootScope.API_KEY = response.data.API_KEY;
        $rootScope.apiConfigurationReady.resolve();

        // if localStorage has no valid auth, try to verify existing IoTAPI session cookie
        if (!$rootScope.isAuthorized) {
            $http({
                method: 'GET',
                url: $rootScope.ApiAddress + 'api/TestAuthorize',
                withCredentials: true
            }).then(function () {
                _storeAuth();
            }, function () {
                console.log('IoTAPI session not valid, login required');
            });
        }

    }, function errorCallback(response) {
        $rootScope.apiConfigurationReady.reject(response);
        console.error('Failed to load API configuration', response);
    });


/*
    $rootScope.serverUpdateHub.connection = new signalR.HubConnectionBuilder().withUrl($rootScope.ApiAddress + "/ServerUpdateHub").build();


    $rootScope.serverUpdateHub.connection.on("broadcastMessage", function (user, message) {
        console.log("received SignalR message: ", message);
    });

    $rootScope.serverUpdateHub.connection.start().then(function () {
        console.log("SignalR connection establisthed");
    }).catch(function (err) {
        return console.error(err.toString());
    });
    */

/*
    document.getElementById("sendButton").addEventListener("click", function (event) {
        var user = document.getElementById("userInput").value;
        var message = document.getElementById("messageInput").value;
        connection.invoke("SendMessage", user, message).catch(function (err) {
            return console.error(err.toString());
        });
        event.preventDefault();
    });
    */

//    $window.document.documentElement.clientWidth = 1800;
//    console.log('Current clientWidth : %s', document.body.clientWidth);
//    console.log('Current width : %s', document.body.width);
//    console.log($window.document.documentElement.clientWidth); // 0

    //using defineProperty
//    Object.defineProperty(dom.window.HTMLHtmlElement.prototype, 'clientWidth', { value: 1234 });
});

/**
 * Configure the Routes
 */
app.config(['$routeProvider', function ($routeProvider) {
    var apiConfigurationResolve = {
        apiConfigurationReady: ['$rootScope', function ($rootScope) {
            return $rootScope.apiConfigurationReady.promise;
        }]
    };

    $routeProvider
        // Home
        .when("/", { templateUrl: "views/main.html", controller: "mainController", resolve: apiConfigurationResolve })
        // Pages
        .when("/fetch", { templateUrl: "views/fetch-data.html", controller: "fetchDataController" })
        .when("/ker_reftabs", { templateUrl: "views/ker_reftabsgui.html", controller: "ker_reftabcontroller", resolve: apiConfigurationResolve })
        .when("/ker_references", { templateUrl: "views/ker_referencesgui.html", controller: "ker_referencecontroller", resolve: apiConfigurationResolve })
        .when("/iot_devices", { mode:"list", templateUrl: "views/iot_devicesgui.html", controller: "iot_devicecontroller", resolve: apiConfigurationResolve })
        .when("/iot_samples", { mode: "list", templateUrl: "views/iot_samplesgui.html", controller: "iot_samplecontroller", resolve: apiConfigurationResolve })
        .when("/iot_tasks", { mode: "list", templateUrl: "views/iot_tasksgui.html?v=202612252152", controller: "iot_taskcontroller", resolve: apiConfigurationResolve })
        .when("/administration/workflows", { templateUrl: "views/workflowlist.html?v=202612261858", controller: "workflowListController", resolve: apiConfigurationResolve })
        .when("/administration/workflows/new", { templateUrl: "views/workflowedit.html?v=202612261858", controller: "workflowEditController", resolve: apiConfigurationResolve })
        .when("/administration/workflows/:id/edit", { templateUrl: "views/workflowedit.html?v=202612261858", controller: "workflowEditController", resolve: apiConfigurationResolve })
        .when("/administration/workflows/monitoring", { templateUrl: "views/workflowmonitoring.html?v=202612261858", controller: "workflowRunMonitoringController", resolve: apiConfigurationResolve })
        .when("/administration/workflows/:workflowId/monitoring", { templateUrl: "views/workflowmonitoring.html?v=202612261858", controller: "workflowRunMonitoringController", resolve: apiConfigurationResolve })
        .when("/lights", { templateUrl: "views/iot_lightsparking.html", controller: "iot_deviceparkingspotcontroller", resolve: apiConfigurationResolve })
        // else 404
        .otherwise("/404", { templateUrl: "views/shared/404.html", controller: "commonController" });
}]);

app.factory('apiAuthInterceptor', function ($q, $rootScope) {
    return {
        responseError: function (response) {
            if ((response.status === 401 || response.status === 403) &&
                response.config && response.config.url &&
                response.config.url.indexOf('/IoTAPI/') !== -1) {
                localStorage.removeItem('iotgui_auth');
                $rootScope.isAuthorized = false;
                console.warn('IoTAPI session expired; login is required');
            }

            return $q.reject(response);
        }
    };
});

app.config(['$httpProvider', function ($httpProvider) {
    $httpProvider.defaults.withCredentials = true;
    $httpProvider.defaults.useXDomain = true;
    delete $httpProvider.defaults.headers.common['X-Requested-With'];
    $httpProvider.defaults.headers.common = {};
    $httpProvider.defaults.headers.post = {};
    $httpProvider.defaults.headers.put = {};
    $httpProvider.defaults.headers.patch = {};
    $httpProvider.interceptors.push('apiAuthInterceptor');
}])

/**
 * Common (404 error)
 */
app.controller('commonController', function ($scope, $http, $filter) {
});


app.service('serverUpdateHub', function ($rootScope) {
    $rootScope.serverUpdateHub = { packageName: 'serverUpdateHub' };
    var myscope = $rootScope.serverUpdateHub;

    $rootScope.serverUpdateHub.init = function () {
        if ($rootScope.serverUpdateHubInit)
            return;

        $rootScope.serverUpdateHubInit = true;

        $rootScope.serverUpdateHub.connection = new signalR.HubConnectionBuilder().withUrl($rootScope.ApiAddress + "ServerUpdateHub").configureLogging(signalR.LogLevel.Warning).build();

        async function start() {
            // Guard: only start if truly disconnected – prevents multiple concurrent retry loops
            if ($rootScope.serverUpdateHub.connection.state !== signalR.HubConnectionState.Disconnected)
                return;
            try {
                await $rootScope.serverUpdateHub.connection.start();
                $rootScope.log(myscope, 'init', "SignalR Connected...", null, null, "success");
            } catch (err) {
                setTimeout(start, 5000);
            }
        };

        // Expose reconnect so loadData(force) can trigger it
        $rootScope.serverUpdateHub.reconnect = start;

        $rootScope.serverUpdateHub.connection.onclose(function () {
            setTimeout(start, 2000);
        });

        $rootScope.serverUpdateHub.connection.on("broadcastMessage", function (user, message) {
            $rootScope.log(myscope, 'init', message, "SignalR message received", null, "info");
        });

        start();
    };
});

