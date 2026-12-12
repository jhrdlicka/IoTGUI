app.controller('mainController', function ($scope, $http, $filter, $uibModal, $cookies, $window, $location, $rootScope) {

    $scope.loadData = function () {
        // refresh dashboard
    }

    $.urlParam = function (name) {
        var results = new RegExp('[\?&]' + name + '=([^&#]*)').exec(window.location.href);
        if (results == null) {
            return null;
        }
        else {
            return decodeURI(results[1]) || 0;
        }
    }

//    $rootScope.isAuthorized = $cookies.get(".AspNetCore.Cookies");
    var token = $.urlParam("token");
    if (token && !$rootScope.isAuthorized) {
        var expires = Date.now() + (30 * 24 * 60 * 60 * 1000);
        localStorage.setItem('iotgui_auth', JSON.stringify({ expires: expires }));
        $rootScope.isAuthorized = true;
    }
//    else // dirty hack!!!
//        $rootScope.isAuthorized = true;

    $scope.googleLogin = function () {
        const url = $rootScope.ApiAddress + "account/google-login?redirectUrl=" + encodeURIComponent(window.location.href);

        window.location.replace(url);
    }


    $scope.googleLogout = function () {
        // Sign out server-side session on IoTAPI first, then clear local state
        $http({
            method: 'GET',
            url: $rootScope.ApiAddress + 'account/google-logout',
            withCredentials: true
        }).finally(function () {
            localStorage.removeItem('iotgui_auth');
            $cookies.remove('.AspNetCore.Cookies');
            $rootScope.isAuthorized = false;
        });
    }

    $scope.testAuthorize = function () {
        $http({
            headers: { "Content-Type": "application/json" },
            url: $rootScope.ApiAddress + "api/TestAuthorize",
            withCredentials: true,            
            method: 'GET'
        })
            .then(function success(response) {
                console.log(response);
                alert(response.data);
            }, function error(error) {
                console.error('error', error);
            });
    }

    $scope.loadData();


});

