import { ITreeItem } from '@/api';
import { type DragTreeHandle } from '@/components/Drag/DragTree';
import DocDelete from '@/pages/document/component/DocDelete';
import DocPropertiesModal from '@/pages/document/component/DocPropertiesModal';
import DocStatus from '@/pages/document/component/DocStatus';
import MoveDocs from '@/pages/document/component/MoveDocs';
import { DomainNodeListItemResp } from '@/request/types';
import { applyMoveToTree, pickNodesFromTree } from './utils';

interface DocListModalsProps {
  kb_id: string;
  deleteOpen: boolean;
  opraData: DomainNodeListItemResp[];
  data: ITreeItem[];
  list: DomainNodeListItemResp[];
  dragTreeRef: React.RefObject<DragTreeHandle | null>;
  statusOpen: 'delete' | null;
  moveOpen: boolean;
  propertiesOpen: boolean;
  isBatch: boolean;
  refresh: () => void;
  setData: React.Dispatch<React.SetStateAction<ITreeItem[]>>;
  onCloseDelete: () => void;
  onCloseStatus: () => void;
  onCloseMove: () => void;
  onCloseProperties: () => void;
  onOkProperties: () => void;
  removeDeep: (items: ITreeItem[], removeIds: Set<string>) => ITreeItem[];
}

const DocListModals = ({
  kb_id,
  deleteOpen,
  opraData,
  data,
  list,
  dragTreeRef,
  statusOpen,
  moveOpen,
  propertiesOpen,
  isBatch,
  refresh,
  setData,
  onCloseDelete,
  onCloseStatus,
  onCloseMove,
  onCloseProperties,
  onOkProperties,
  removeDeep,
}: DocListModalsProps) => (
  <>
    <DocDelete
      open={deleteOpen}
      onClose={onCloseDelete}
      data={opraData}
      onDeleted={ids => {
        setData(prev => removeDeep(prev, new Set(ids)));
        refresh();
      }}
    />
    <DocStatus
      status={statusOpen || 'delete'}
      data={opraData}
      kb_id={kb_id}
      open={!!statusOpen}
      refresh={refresh}
      onClose={onCloseStatus}
    />
    <MoveDocs
      open={moveOpen}
      data={list}
      selected={opraData}
      refresh={refresh}
      onMoved={({ ids, parentId }) => {
        setData(prev => {
          const idSet = new Set(ids);
          const { remaining, picked } = pickNodesFromTree(prev, idSet);
          return applyMoveToTree(remaining, picked, parentId);
        });
        refresh();
        setTimeout(() => {
          if (ids[0]) dragTreeRef.current?.scrollToItem(ids[0]);
        }, 120);
      }}
      onClose={onCloseMove}
    />
    <DocPropertiesModal
      open={propertiesOpen}
      onCancel={onCloseProperties}
      onOk={onOkProperties}
      data={opraData}
      isBatch={isBatch}
    />
  </>
);

export default DocListModals;
