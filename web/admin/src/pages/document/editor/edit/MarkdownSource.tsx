import {
  EditorMarkdown,
  MarkdownEditorRef,
  TocList,
  UploadFunction,
  useTiptap,
  UseTiptapReturn,
} from '@ctzhian/tiptap';
import { message } from '@ctzhian/ui';
import { useLayoutEffect, useRef } from 'react';

interface MarkdownSourceProps {
  editorRef: React.Ref<MarkdownEditorRef>;
  previewRef: React.RefObject<UseTiptapReturn['editor'] | null>;
  value: string;
  onUpload: UploadFunction;
  onChange: (value: string) => void;
  onTocUpdate: (toc: TocList) => void;
}

// EditorMarkdown 会将传入的编辑器设为只读，并在每次输入时替换预览正文。
// 单独创建预览，避免污染可视编辑器的内容、选择和撤销记录。
const MarkdownSource = ({
  editorRef,
  previewRef,
  value,
  onUpload,
  onChange,
  onTocUpdate,
}: MarkdownSourceProps) => {
  const initial = useRef(value);
  const { editor } = useTiptap({
    editable: false,
    immediatelyRender: true,
    contentType: 'markdown',
    content: initial.current,
    baseUrl: window.__BASENAME__ || '',
    exclude: ['invisibleCharacters', 'youtube', 'mention', 'aiWriting'],
    onError: error => message.error(error.message),
    onTocUpdate,
  });

  useLayoutEffect(() => {
    previewRef.current = editor;
    return () => {
      previewRef.current = null;
    };
  }, [editor, previewRef]);

  return (
    <EditorMarkdown
      ref={editorRef}
      editor={editor}
      value={value}
      onUpload={onUpload}
      placeholder='请输入文档内容'
      onAceChange={text => {
        if (previewRef.current === editor) onChange(text);
      }}
      height='calc(100vh - 173px)'
    />
  );
};

export default MarkdownSource;
