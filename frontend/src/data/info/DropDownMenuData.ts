import {updateActivePopupType} from '../../store/general/actionCreators';
import {PopupWindowType} from '../enums/PopupWindowType';
import {store} from '../../index';
import {Language, LanguageConfig} from '../LanguageConfig';
import {isDemoMode} from '../../demo/DemoMode';

export type DropDownMenuNode = {
    name: string
    description?: string
    imageSrc: string
    imageAlt: string
    disabled: boolean
    divider?: boolean
    onClick?: () => void
    children?: DropDownMenuNode[]
}

export const getDropDownMenuData = (
    language: Language,
    {hasCoreEngine = false, hasExtensionEngine = false} = {},
): DropDownMenuNode[] => {
    const texts = LanguageConfig[language];

    const menu: DropDownMenuNode[] = [
        {
            name: texts.actions.title,
            imageSrc: 'ico/actions.png',
            imageAlt: 'actions',
            disabled: false,
            children: [
                {
                    name: texts.actions.editLabels.name,
                    description: texts.actions.editLabels.description,
                    imageSrc: 'ico/tags.png',
                    imageAlt: 'labels',
                    disabled: false,
                    onClick: () => store.dispatch(updateActivePopupType(PopupWindowType.UPDATE_LABEL))
                },
                {
                    name: texts.actions.uploadFiles.name,
                    description: texts.actions.uploadFiles.description,
                    imageSrc: 'ico/camera.png',
                    imageAlt: 'upload',
                    disabled: false,
                    onClick: () => store.dispatch(updateActivePopupType(PopupWindowType.IMPORT_IMAGES))
                },
                {
                    name: texts.actions.importAnnotations.name,
                    description: texts.actions.importAnnotations.description,
                    imageSrc: 'ico/import-labels.png',
                    imageAlt: 'import-labels',
                    disabled: false,
                    onClick: () => store.dispatch(updateActivePopupType(PopupWindowType.IMPORT_ANNOTATIONS))
                },
                {
                    name: texts.actions.exportAnnotations.name,
                    description: texts.actions.exportAnnotations.description,
                    imageSrc: 'ico/export-labels.png',
                    imageAlt: 'export-labels',
                    disabled: false,
                    onClick: () => store.dispatch(updateActivePopupType(PopupWindowType.EXPORT_ANNOTATIONS))
                },
            ]
        }
    ];

    if (isDemoMode) return menu;

    if (hasCoreEngine) {
        menu[0].children.push({
            name: texts.modelManagement.callModels,
            imageSrc: 'ico/ai.png',
            imageAlt: 'local-models',
            disabled: false,
            onClick: () => store.dispatch(updateActivePopupType(PopupWindowType.CALL_MODEL)),
        });
    }

    if (hasExtensionEngine) {
        menu[0].children.push({
            name: texts.modelManagement.modelInspector,
            imageSrc: 'ico/eye.png',
            imageAlt: 'model-inspector',
            disabled: false,
            onClick: () => store.dispatch(updateActivePopupType(PopupWindowType.MODEL_INSPECTOR)),
        });
    }

    return menu;
};

// 保持向后兼容性，默认使用英文
export const DropDownMenuData: DropDownMenuNode[] = getDropDownMenuData(Language.ENGLISH);
