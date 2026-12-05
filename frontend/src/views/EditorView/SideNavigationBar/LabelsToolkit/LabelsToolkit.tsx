import React from "react";
import './LabelsToolkit.scss';
import {ImageData} from "../../../../store/labels/types";
import {updateActiveLabelId, updateActiveLabelType, updateActiveLabelViewType, updateImageDataById} from "../../../../store/labels/actionCreators";
import {updateCustomCursorStyle} from "../../../../store/general/actionCreators";
import {CustomCursorStyle} from "../../../../data/enums/CustomCursorStyle";
import {store} from "../../../../index";
import {AppState} from "../../../../store";
import {connect} from "react-redux";
import {LabelType} from "../../../../data/enums/LabelType";
import {ProjectType} from "../../../../data/enums/ProjectType";
import {ISize} from "../../../../interfaces/ISize";
import classNames from "classnames";
import {find} from "lodash";
import {ILabelToolkit, getLabelToolkitData} from "../../../../data/info/LabelToolkitData";
import {Settings} from "../../../../settings/Settings";
import {Language} from "../../../../data/LanguageConfig";
import AllLabelsList from "../AllLabelsList/AllLabelsList";
import RectLabelsList from "../RectLabelsList/RectLabelsList";
import PointLabelsList from "../PointLabelsList/PointLabelsList";
import PolygonLabelsList from "../PolygonLabelsList/PolygonLabelsList";
import {ContextManager} from "../../../../logic/hotkey/ContextManager";
import {ContextType} from "../../../../data/enums/ContextType";
import {EventType} from "../../../../data/enums/EventType";
import LineLabelsList from "../LineLabelsList/LineLabelsList";
import TagLabelsList from "../TagLabelsList/TagLabelsList";

interface IProps {
    activeImageIndex:number,
    activeLabelViewType: LabelType;
    smartAnnotationActive: boolean;
    imagesData: ImageData[];
    projectType: ProjectType;
    updateImageDataById: typeof updateImageDataById;
    updateActiveLabelType: typeof updateActiveLabelType;
    updateActiveLabelViewType: typeof updateActiveLabelViewType;
    updateActiveLabelId: typeof updateActiveLabelId;
    language: Language;
}

interface IState {
    size: ISize;
}

class LabelsToolkit extends React.Component<IProps, IState> {
    private labelsToolkitRef: HTMLDivElement;
    private readonly tabs: LabelType[];

    constructor(props: IProps) {
        super(props);

        this.state = {
            size: null,
        };

        this.tabs = props.projectType === ProjectType.IMAGE_RECOGNITION ?
            [
                LabelType.IMAGE_RECOGNITION
            ] :
            [
                LabelType.ALL,
                LabelType.POINT,
                LabelType.RECT,
                LabelType.POLYGON
            ];

        // 移除构造函数中的状态更新，避免渲染问题
    }

    public componentDidMount(): void {
        this.updateToolkitSize();
        window.addEventListener(EventType.RESIZE, this.updateToolkitSize);
    }

    public componentWillUnmount(): void {
        window.removeEventListener(EventType.RESIZE, this.updateToolkitSize);
    }

    private updateToolkitSize = () => {
        if (!this.labelsToolkitRef)
            return;

        const listBoundingBox = this.labelsToolkitRef.getBoundingClientRect();
        this.setState({
            size: {
                width: listBoundingBox.width,
                height: listBoundingBox.height
            }
        })
    };

    private headerClickHandler = (index: number) => {
        let activeTab = this.tabs[index];
        if (activeTab === this.props.activeLabelViewType) {
            const adjacent = this.tabs[index + 1] ?? this.tabs[index - 1];
            if (!adjacent) return;
            activeTab = adjacent;
        }
        // 侧栏 tab 总是更新视图过滤器
        this.props.updateActiveLabelViewType(activeTab);
        this.props.updateActiveLabelId(null);
        // 智能标注未激活时：顺带把顶部工具也切到对应视图的编辑模式
        //   查看全部 → ALL 手拖模式
        //   点标签 → 绘制点
        //   检测标签 → 绘制矩形框
        //   分割标签 → 绘制多边形
        // 智能标注激活时：只改视图，工具保持智能标注
        if (!this.props.smartAnnotationActive) {
            this.props.updateActiveLabelType(activeTab);
            store.dispatch(updateCustomCursorStyle(CustomCursorStyle.DEFAULT));
        }
    };

    private renderChildren = () => {
        const {size} = this.state;
        const {activeImageIndex, imagesData, activeLabelViewType} = this.props;
        return this.tabs.reduce((children, labelType: LabelType, index: number) => {
            const isActive: boolean = labelType === activeLabelViewType;
            const labelToolkitData = getLabelToolkitData(this.props.language);
            const tabData: ILabelToolkit = find(labelToolkitData, {labelType});
            const activeTabContentHeight: number = size.height - this.tabs.length * Settings.TOOLKIT_TAB_HEIGHT_PX;
            const getClassName = (baseClass: string) => classNames(
                baseClass,
                {
                    "active": isActive,
                }
            );

            const header =
                <button
                    key={"Header_" + index}
                    type="button"
                    className={getClassName("Header")}
                    aria-expanded={isActive}
                    onClick={() => this.headerClickHandler(index)}
                    style={{height: Settings.TOOLKIT_TAB_HEIGHT_PX}}
                >
                    <span className="Marker"/>
                    <span className="HeaderGroupWrapper">
                        <img
                            draggable={false}
                            className="Ico"
                            src={tabData.imageSrc}
                            alt=""
                        />
                        {tabData.headerText}
                    </span>
                    <span className="HeaderGroupWrapper">
                        <img
                            draggable={false}
                            className="Arrow"
                            src={"ico/down.png"}
                            alt=""
                        />
                    </span>
                </button>;

            const content =
                <div
                    key={"Content_" + index}
                    className={getClassName("Content")}
                    style={{height: isActive ? activeTabContentHeight : 0}}
                >
                    {labelType === LabelType.ALL && <AllLabelsList
                        size={{
                            width: size.width - 20,
                            height: activeTabContentHeight - 20
                        }}
                        imageData={imagesData[activeImageIndex]}
                    />}
                    {labelType === LabelType.RECT && <RectLabelsList
                        size={{
                            width: size.width - 20,
                            height: activeTabContentHeight - 20
                        }}
                        imageData={imagesData[activeImageIndex]}
                    />}
                    {labelType === LabelType.POINT && <PointLabelsList
                        size={{
                            width: size.width - 20,
                            height: activeTabContentHeight - 20
                        }}
                        imageData={imagesData[activeImageIndex]}
                    />}
                    {labelType === LabelType.LINE && <LineLabelsList
                        size={{
                            width: size.width - 20,
                            height: activeTabContentHeight - 20
                        }}
                        imageData={imagesData[activeImageIndex]}
                    />}
                    {labelType === LabelType.POLYGON && <PolygonLabelsList
                        size={{
                            width: size.width - 20,
                            height: activeTabContentHeight - 20
                        }}
                        imageData={imagesData[activeImageIndex]}
                    />}
                    {labelType === LabelType.IMAGE_RECOGNITION && <TagLabelsList
                        size={{
                            width: size.width - 20,
                            height: activeTabContentHeight - 20
                        }}
                        imageData={imagesData[activeImageIndex]}
                    />}
                </div>;

            children.push([header, content]);
            return children;
        }, [])
    };

    public render() {
        return(
            <div
                className="LabelsToolkit"
                ref={ref => this.labelsToolkitRef = ref}
                onClick={() => ContextManager.switchCtx(ContextType.RIGHT_NAVBAR)}
            >
                {this.state.size && this.renderChildren()}
            </div>
        )
    }
}

const mapDispatchToProps = {
    updateImageDataById,
    updateActiveLabelType,
    updateActiveLabelViewType,
    updateActiveLabelId
};

const mapStateToProps = (state: AppState) => ({
    activeImageIndex: state.labels.activeImageIndex,
    activeLabelViewType: state.labels.activeLabelViewType,
    smartAnnotationActive: state.general.smartAnnotationActive,
    imagesData: state.labels.imagesData,
    projectType: state.general.projectData.type,
    language: state.general.language
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(LabelsToolkit);
