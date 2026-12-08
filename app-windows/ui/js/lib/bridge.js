// Fonctions de l'appli Windows (preload) ; null si l'interface est ouverte ailleurs (tests dans un navigateur)
export const bridge = typeof window !== 'undefined' && window.sarkDesktop?.features ? window.sarkDesktop : null;
