import {PopupWindowType} from '../data/enums/PopupWindowType';

export const isPopupAvailable = (popup: PopupWindowType | null): boolean => {
    void popup;
    return true;
};
