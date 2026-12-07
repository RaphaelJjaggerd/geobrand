// Starts the app once every feature has registered itself.
(function (MI) {
  const globe = MI.app.$('homeGlobe');
  MI.home.chips(window.SKIN.home(globe), globe);
  MI.account.paint(); MI.app.paintStats(); MI.app.go('today');
})(window.MI);
