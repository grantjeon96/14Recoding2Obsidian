import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, Square, Play, Pause, RefreshCw, Upload, Settings, Save, 
  CheckCircle, AlertCircle, FileText, Sparkles, ChevronRight, Download, Volume2 
} from 'lucide-react';
import confetti from 'canvas-confetti';

function App() {
  // 상태 변수 정의
  const [settings, setSettings] = useState({
    geminiApiKey: '',
    obsidianPath: '',
    defaultTemplate: ''
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMobileHttp, setIsMobileHttp] = useState(false);
  
  // 녹음 관련 상태
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState('');
  
  // 파일 업로드 관련 상태
  const [selectedFile, setSelectedFile] = useState(null);
  
  // 분석 및 저장 상태
  const [status, setStatus] = useState('idle'); // idle, uploading, analyzing, success, error
  const [errorMessage, setErrorMessage] = useState('');
  const [analysisResult, setAnalysisResult] = useState(null);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [folderName, setFolderName] = useState('MeetingNotes');
  const [activeResultTab, setActiveResultTab] = useState('summary'); // summary, transcript, actionItems
  
  // 에디터 수정용 상태
  const [editedSummary, setEditedSummary] = useState('');
  const [editedTranscript, setEditedTranscript] = useState('');
  const [editedActionItems, setEditedActionItems] = useState('');
  
  // 옵시디언 저장 상태
  const [saveStatus, setSaveStatus] = useState('idle'); // idle, saving, saved, error
  const [saveMessage, setSaveMessage] = useState('');

  // Refs
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animationFrameRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  // 로컬 IP 접속 시 HTTP 보안에 따른 마이크 제한 여부 감지 및 설정 로드
  useEffect(() => {
    // HTTP 접속이면서 localhost가 아닌 경우 모바일 마이크 녹음 차단 경고 표시
    const isHttp = window.location.protocol === 'http:';
    const isNotLocalhost = window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
    if (isHttp && isNotLocalhost) {
      setIsMobileHttp(true);
    }

    // 백엔드 설정 가져오기
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      const res = await fetch('/api/settings');
      const data = await res.json();
      setSettings(data);
    } catch (e) {
      console.error('설정 로드 실패:', e);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      const data = await res.json();
      if (data.success) {
        setIsSettingsOpen(false);
        alert('설정이 저장되었습니다!');
      } else {
        alert('설정 저장 실패: ' + data.error);
      }
    } catch (err) {
      alert('설정 저장 오류: ' + err.message);
    }
  };

  // ----------------------------------------------------
  // 오디오 녹음 로직 (MediaRecorder & Web Audio API Visualizer)
  // ----------------------------------------------------

  const startRecording = async () => {
    audioChunksRef.current = [];
    setAudioBlob(null);
    setAudioUrl('');
    setSelectedFile(null);
    setRecordingTime(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        setAudioBlob(audioBlob);
        setAudioUrl(URL.createObjectURL(audioBlob));
        
        // 시각화 애니메이션 종료
        stopVisualizer();
      };

      // 실시간 시각화 시작
      startVisualizer(stream);

      // 녹음 시작
      mediaRecorder.start(1000); // 1초마다 데이터 분할 전송
      setIsRecording(true);
      setIsPaused(false);

      // 타이머 시작
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);

    } catch (err) {
      console.error('마이크 접근 실패:', err);
      alert('마이크에 접근할 수 없습니다. 권한을 허용했는지 확인해 주세요.');
    }
  };

  const pauseRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      if (isPaused) {
        mediaRecorderRef.current.resume();
        setIsPaused(false);
        timerRef.current = setInterval(() => {
          setRecordingTime((prev) => prev + 1);
        }, 1000);
      } else {
        mediaRecorderRef.current.pause();
        setIsPaused(true);
        clearInterval(timerRef.current);
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setIsPaused(false);
      clearInterval(timerRef.current);

      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
    }
  };

  // Web Audio API를 활용한 오디오 시각화 파형 그리기
  const startVisualizer = (stream) => {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = audioContext.createAnalyser();
    const source = audioContext.createMediaStreamSource(stream);
    
    source.connect(analyser);
    analyser.fftSize = 256;
    
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    
    audioContextRef.current = audioContext;
    analyserRef.current = analyser;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasCtx = canvas.getContext('2d');
    
    const draw = () => {
      if (!canvas) return;
      const WIDTH = canvas.width;
      const HEIGHT = canvas.height;
      
      animationFrameRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);
      
      canvasCtx.fillStyle = '#161c2d';
      canvasCtx.fillRect(0, 0, WIDTH, HEIGHT);
      
      const barWidth = (WIDTH / bufferLength) * 2.5;
      let barHeight;
      let x = 0;
      
      for (let i = 0; i < bufferLength; i++) {
        barHeight = dataArray[i] / 1.5;
        
        // 그라데이션 적용
        const gradient = canvasCtx.createLinearGradient(0, HEIGHT, 0, 0);
        gradient.addColorStop(0, '#8b5cf6');
        gradient.addColorStop(1, '#10b981');
        
        canvasCtx.fillStyle = gradient;
        canvasCtx.fillRect(x, HEIGHT - barHeight, barWidth, barHeight);
        
        x += barWidth + 1;
      }
    };
    
    draw();
  };

  const stopVisualizer = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
    }
    // 캔버스 초기화
    const canvas = canvasRef.current;
    if (canvas) {
      const canvasCtx = canvas.getContext('2d');
      canvasCtx.fillStyle = '#161c2d';
      canvasCtx.fillRect(0, 0, canvas.width, canvas.height);
    }
  };

  // 녹음 초기화
  const resetRecording = () => {
    stopRecording();
    setAudioBlob(null);
    setAudioUrl('');
    setRecordingTime(0);
  };

  // 시간 포맷 (MM:SS)
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // ----------------------------------------------------
  // 오디오 분석 및 요약 요청 로직
  // ----------------------------------------------------

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setSelectedFile(file);
      resetRecording(); // 녹음된 오디오가 있으면 제거
    }
  };

  const startAnalysis = async () => {
    let fileToUpload = null;
    
    if (audioBlob) {
      fileToUpload = new File([audioBlob], 'meeting_recording.webm', { type: 'audio/webm' });
    } else if (selectedFile) {
      fileToUpload = selectedFile;
    }

    if (!fileToUpload) {
      alert('분석할 녹음본이나 오디오 파일을 업로드/지정해 주세요.');
      return;
    }

    if (!settings.geminiApiKey) {
      alert('AI 요약을 진행하려면 먼저 우측 상단 설정 아이콘을 눌러 Gemini API Key를 설정해야 합니다.');
      setIsSettingsOpen(true);
      return;
    }

    setStatus('uploading');
    setErrorMessage('');
    setAnalysisResult(null);

    try {
      // 1. 오디오 파일 서버에 업로드
      const formData = new FormData();
      formData.append('audio', fileToUpload);

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });
      const uploadData = await uploadRes.json();

      if (!uploadData.success) {
        throw new Error(uploadData.error || '오디오 업로드에 실패했습니다.');
      }

      // 2. 업로드 완료 후 AI 요약 분석 요청
      setStatus('analyzing');
      const summarizeRes = await fetch('/api/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: uploadData.fileName,
          summaryStyle: 'default'
        })
      });
      const summarizeData = await summarizeRes.json();

      if (!summarizeData.success) {
        throw new Error(summarizeData.error || 'AI 회의록 생성에 실패했습니다.');
      }

      // 결과 수신
      setAnalysisResult(summarizeData);
      setEditedSummary(summarizeData.summary);
      setEditedTranscript(summarizeData.transcript);
      setEditedActionItems(summarizeData.actionItems);
      
      // 자동 제목 매핑
      const today = new Date();
      const dateStr = today.toISOString().split('T')[0];
      setMeetingTitle(`${dateStr}_회의록_요약`);

      setStatus('success');
      
      // 저장 성공 파티 효과
      confetti({
        particleCount: 150,
        spread: 80,
        origin: { y: 0.6 }
      });

    } catch (err) {
      console.error(err);
      setStatus('error');
      setErrorMessage(err.message || '알 수 없는 오류가 발생했습니다.');
    }
  };

  // ----------------------------------------------------
  // Obsidian 저장 로직
  // ----------------------------------------------------

  const handleSaveToObsidian = async () => {
    if (!meetingTitle.trim()) {
      alert('회의 기록에 사용할 제목을 입력해 주세요.');
      return;
    }

    if (!settings.obsidianPath) {
      alert('설정 메뉴에서 옵시디언 볼트(Vault) 절대 경로를 입력한 후 저장해 주세요.');
      setIsSettingsOpen(true);
      return;
    }

    setSaveStatus('saving');
    setSaveMessage('');

    // 최종 Obsidian 마크다운 형식 빌드
    const finalContent = settings.defaultTemplate
      ? settings.defaultTemplate
          .replace('{{TITLE}}', meetingTitle)
          .replace('{{DATE}}', analysisResult.date || new Date().toLocaleDateString())
          .replace('{{SUMMARY}}', editedSummary)
          .replace('{{ACTION_ITEMS}}', editedActionItems)
          .replace('{{TRANSCRIPT}}', editedTranscript)
      : `# ${meetingTitle}\n\n- 작성일: ${analysisResult.date || new Date().toLocaleDateString()}\n\n## 📝 요약\n${editedSummary}\n\n## 🎯 향후 액션 아이템\n${editedActionItems}\n\n## 💬 전체 대화 내용\n${editedTranscript}`;

    try {
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: meetingTitle,
          content: finalContent,
          folderName: folderName
        })
      });
      const data = await res.json();

      if (data.success) {
        setSaveStatus('saved');
        setSaveMessage(data.message);
        
        // 파티 효과 한 번 더!
        confetti({
          particleCount: 100,
          spread: 60,
          colors: ['#8b5cf6', '#10b981']
        });
      } else {
        setSaveStatus('error');
        setSaveMessage(data.error || '저장에 실패했습니다.');
      }
    } catch (err) {
      setSaveStatus('error');
      setSaveMessage(err.message || '저장 요청 중 예외가 발생했습니다.');
    }
  };

  return (
    <div className="app-container">
      {/* 대시보드 헤더 */}
      <header className="glass-card" style={{ padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ background: 'var(--primary)', padding: '10px', borderRadius: '12px', boxShadow: '0 0 15px var(--primary-glow)' }}>
            <Mic size={24} style={{ color: '#fff' }} />
          </div>
          <div style={{ textAlign: 'left' }}>
            <h1 style={{ fontSize: '1.6rem', fontFamily: 'var(--font-heading)', fontWeight: '800', margin: 0, background: 'linear-gradient(135deg, #FFF 0%, #8B5CF6 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              Rec2Obsidian
            </h1>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>회의 녹음 AI 요약 및 옵시디언 자동 저장기</p>
          </div>
        </div>
        <button className="btn btn-secondary" onClick={() => setIsSettingsOpen(true)} style={{ padding: '10px' }} title="설정">
          <Settings size={20} />
        </button>
      </header>

      {/* 모바일 HTTP에 따른 HTTPS 및 마이크 미지원 긴급 안내문 */}
      {isMobileHttp && (
        <div className="glass-card" style={{ padding: '16px', borderColor: 'var(--danger)', background: 'rgba(239, 68, 68, 0.05)', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
          <AlertCircle size={24} style={{ color: 'var(--danger)', flexShrink: 0 }} />
          <div style={{ textAlign: 'left' }}>
            <h3 style={{ color: 'var(--danger)', fontSize: '0.95rem', fontWeight: '700', marginBottom: '4px' }}>모바일 기기 마이크 사용 안내</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              모바일 기기에서 HTTP 접속 시 브라우저 보안 규정에 따라 다이렉트 마이크 녹음이 차단됩니다. 
              <strong> 휴대폰 자체 녹음기 앱</strong>으로 녹음한 파일을 저장한 뒤 아래 <strong>'오디오 파일 직접 업로드'</strong> 기능을 이용하시면 정상적으로 사용이 가능합니다!
            </p>
          </div>
        </div>
      )}

      {/* 메인 콘텐츠 영역: 2단 분할 그리드 */}
      <main style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px' }}>
        
        {/* 왼쪽 섹션: 입력 및 음성 수집 (녹음 & 파일 선택) */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* 음성 녹음 제어 카드 */}
          <div className="glass-card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px', textAlign: 'center' }}>
            <div style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
              <h2 style={{ fontSize: '1.2rem', fontFamily: 'var(--font-heading)', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Mic size={18} style={{ color: 'var(--primary)' }} />
                실시간 회의 녹음
              </h2>
            </div>

            {/* 녹음 상태 및 파형 캔버스 */}
            <div style={{ position: 'relative', width: '100%', height: '120px', borderRadius: '12px', overflow: 'hidden', background: '#161c2d', border: '1px solid var(--border-color)' }}>
              <canvas ref={canvasRef} width="400" height="120" style={{ width: '100%', height: '100%', display: 'block' }}></canvas>
              
              {!isRecording && !audioBlob && (
                <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', color: 'var(--text-muted)' }}>
                  <Volume2 size={32} style={{ marginBottom: '8px', opacity: 0.5 }} />
                  <span style={{ fontSize: '0.85rem' }}>회의를 녹음할 준비가 되었습니다</span>
                </div>
              )}

              {isRecording && (
                <div style={{ position: 'absolute', top: '10px', right: '12px', background: 'rgba(239, 68, 68, 0.2)', color: 'var(--danger)', fontSize: '0.75rem', fontWeight: '700', padding: '4px 8px', borderRadius: '20px', display: 'flex', alignItems: 'center', gap: '4px' }} className="recording-pulse">
                  <span style={{ width: '6px', height: '6px', background: 'var(--danger)', borderRadius: '50%' }}></span>
                  REC
                </div>
              )}
            </div>

            {/* 녹음 시간 표시 */}
            <div style={{ fontSize: '2.5rem', fontWeight: '800', fontFamily: 'var(--font-heading)', color: isRecording ? '#fff' : 'var(--text-secondary)' }}>
              {formatTime(recordingTime)}
            </div>

            {/* 녹음 제어 버튼 세트 */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {!isRecording && !audioBlob && (
                <button className="btn btn-primary" onClick={startRecording} disabled={isMobileHttp}>
                  <Mic size={18} />
                  녹음 시작
                </button>
              )}

              {isRecording && (
                <>
                  <button className="btn btn-secondary" onClick={pauseRecording}>
                    {isPaused ? <Play size={18} /> : <Pause size={18} />}
                    {isPaused ? '재개' : '일시정지'}
                  </button>
                  <button className="btn btn-danger" onClick={stopRecording}>
                    <Square size={18} />
                    녹음 종료
                  </button>
                </>
              )}

              {audioBlob && (
                <>
                  <audio src={audioUrl} controls style={{ width: '100%', marginTop: '10px' }}></audio>
                  <button className="btn btn-secondary" onClick={resetRecording} style={{ width: '100%' }}>
                    <RefreshCw size={16} />
                    다시 녹음하기
                  </button>
                </>
              )}
            </div>
          </div>

          {/* 오디오 파일 직접 업로드 카드 */}
          <div className="glass-card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
              <h2 style={{ fontSize: '1.2rem', fontFamily: 'var(--font-heading)', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Upload size={18} style={{ color: 'var(--secondary)' }} />
                오디오 파일 직접 업로드
              </h2>
            </div>

            <div 
              style={{ border: '2px dashed var(--border-color)', borderRadius: '12px', padding: '30px 20px', textAlign: 'center', cursor: 'pointer', background: selectedFile ? 'rgba(16, 185, 129, 0.03)' : 'transparent', transition: 'all 0.2s' }}
              onClick={() => document.getElementById('file-input').click()}
            >
              <Upload size={32} style={{ color: selectedFile ? 'var(--secondary)' : 'var(--text-muted)', marginBottom: '12px' }} />
              <input 
                id="file-input" 
                type="file" 
                accept="audio/*" 
                style={{ display: 'none' }} 
                onChange={handleFileChange} 
              />
              {selectedFile ? (
                <div>
                  <p style={{ fontWeight: '600', color: '#fff', fontSize: '0.95rem', wordBreak: 'break-all' }}>{selectedFile.name}</p>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</p>
                </div>
              ) : (
                <div>
                  <p style={{ fontWeight: '500', fontSize: '0.9rem' }}>여기를 터치하여 회의 파일 첨부</p>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>mp3, wav, m4a, webm 등 모든 오디오 지원</p>
                </div>
              )}
            </div>

            {selectedFile && (
              <button className="btn btn-secondary" onClick={() => setSelectedFile(null)} style={{ padding: '8px' }}>
                선택 취소
              </button>
            )}
          </div>

          {/* AI 분석 요약 실행 버튼 */}
          <button 
            className="btn btn-primary" 
            style={{ width: '100%', padding: '16px', fontSize: '1.1rem', background: 'linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%)' }}
            disabled={!audioBlob && !selectedFile || status === 'uploading' || status === 'analyzing'}
            onClick={startAnalysis}
          >
            {status === 'uploading' && (
              <>
                <RefreshCw size={18} className="spinner" style={{ animation: 'spin 1s linear infinite' }} />
                오디오 파일 업로드 중...
              </>
            )}
            {status === 'analyzing' && (
              <>
                <Sparkles size={18} style={{ animation: 'pulse 1.5s infinite' }} />
                AI가 회의록 분석 및 요약 중...
              </>
            )}
            {status !== 'uploading' && status !== 'analyzing' && (
              <>
                <Sparkles size={18} />
                AI 회의록 생성 및 요약 시작
              </>
            )}
          </button>
        </section>

        {/* 오른쪽 섹션: 분석 결과 미리보기 및 옵시디언 전송 */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* 상태 표시 및 에러 알림 */}
          {status === 'error' && (
            <div className="glass-card" style={{ padding: '16px', borderColor: 'var(--danger)', background: 'rgba(239, 68, 68, 0.05)', display: 'flex', gap: '12px', alignItems: 'center' }}>
              <AlertCircle size={24} style={{ color: 'var(--danger)' }} />
              <div style={{ textAlign: 'left' }}>
                <h4 style={{ color: 'var(--danger)', fontSize: '0.9rem', fontWeight: '700' }}>분석 실패</h4>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{errorMessage}</p>
              </div>
            </div>
          )}

          {/* 분석 완료 결과 카드 */}
          <div className="glass-card" style={{ padding: '24px', flexGrow: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.2rem', fontFamily: 'var(--font-heading)', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={18} style={{ color: 'var(--primary)' }} />
                AI 회의록 분석 결과
              </h2>
              {analysisResult && (
                <span style={{ fontSize: '0.75rem', color: 'var(--secondary)', background: 'rgba(16, 185, 129, 0.1)', padding: '2px 8px', borderRadius: '12px', fontWeight: '600' }}>
                  분석 완료
                </span>
              )}
            </div>

            {analysisResult ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', flexGrow: 1 }}>
                
                {/* 결과 탭 선택기 */}
                <div className="tab-container">
                  <button className={`tab-btn ${activeResultTab === 'summary' ? 'active' : ''}`} onClick={() => setActiveResultTab('summary')}>핵심 요약</button>
                  <button className={`tab-btn ${activeResultTab === 'actionItems' ? 'active' : ''}`} onClick={() => setActiveResultTab('actionItems')}>액션 아이템</button>
                  <button className={`tab-btn ${activeResultTab === 'transcript' ? 'active' : ''}`} onClick={() => setActiveResultTab('transcript')}>전체 대화록</button>
                </div>

                {/* 에디터 텍스트 영역 */}
                <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
                  {activeResultTab === 'summary' && (
                    <>
                      <label className="input-label">요약 내용 편집 (마크다운 적용)</label>
                      <textarea 
                        className="input-field" 
                        style={{ height: '240px', flexGrow: 1, resize: 'vertical', fontFamily: 'var(--font-sans)', fontSize: '0.9rem', lineHeight: '1.6' }}
                        value={editedSummary}
                        onChange={(e) => setEditedSummary(e.target.value)}
                      />
                    </>
                  )}
                  {activeResultTab === 'actionItems' && (
                    <>
                      <label className="input-label">향후 할 일 목록 편집</label>
                      <textarea 
                        className="input-field" 
                        style={{ height: '240px', flexGrow: 1, resize: 'vertical', fontFamily: 'var(--font-sans)', fontSize: '0.9rem', lineHeight: '1.6' }}
                        value={editedActionItems}
                        onChange={(e) => setEditedActionItems(e.target.value)}
                      />
                    </>
                  )}
                  {activeResultTab === 'transcript' && (
                    <>
                      <label className="input-label">음성 변환 텍스트 원본 편집</label>
                      <textarea 
                        className="input-field" 
                        style={{ height: '240px', flexGrow: 1, resize: 'vertical', fontFamily: 'var(--font-sans)', fontSize: '0.9rem', lineHeight: '1.6' }}
                        value={editedTranscript}
                        onChange={(e) => setEditedTranscript(e.target.value)}
                      />
                    </>
                  )}
                </div>

                {/* 옵시디언 저장 메타데이터 입력 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label className="input-label">회의 기록 제목</label>
                    <input 
                      type="text" 
                      className="input-field" 
                      placeholder="예: 2026-05-28_기획 회의"
                      value={meetingTitle}
                      onChange={(e) => setMeetingTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="input-label">옵시디언 하위 폴더명</label>
                    <input 
                      type="text" 
                      className="input-field" 
                      placeholder="예: MeetingNotes"
                      value={folderName}
                      onChange={(e) => setFolderName(e.target.value)}
                    />
                  </div>
                </div>

                {/* 옵시디언 전송 제어 영역 */}
                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <button className="btn btn-success" onClick={handleSaveToObsidian} disabled={saveStatus === 'saving'} style={{ width: '100%', fontSize: '1rem', padding: '14px' }}>
                    <Save size={18} />
                    {saveStatus === 'saving' ? '옵시디언 저장 중...' : '옵시디언 볼트에 회의록 추가 저장'}
                  </button>

                  {saveStatus === 'saved' && (
                    <div style={{ color: 'var(--secondary)', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', justifyContent: 'center' }}>
                      <CheckCircle size={16} />
                      <span>{saveMessage}</span>
                    </div>
                  )}
                  {saveStatus === 'error' && (
                    <div style={{ color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', justifyContent: 'center' }}>
                      <AlertCircle size={16} />
                      <span>저장 오류: {saveMessage}</span>
                    </div>
                  )}
                </div>

              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: '300px', color: 'var(--text-muted)', textAlign: 'center' }}>
                <Sparkles size={48} style={{ opacity: 0.2, marginBottom: '16px' }} />
                <p style={{ fontSize: '0.95rem', fontWeight: '500' }}>아직 분석된 회의 내용이 없습니다</p>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', maxWidth: '280px', marginTop: '6px' }}>왼쪽 섹션에서 오디오 녹음을 하거나 오디오 파일을 업로드하여 AI 분석을 실행해 보세요.</p>
              </div>
            )}
          </div>
        </section>

      </main>

      {/* 설정 슬라이드오버 모달 */}
      {isSettingsOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 999, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '500px', padding: '24px', background: '#0f1422', position: 'relative' }}>
            <h2 style={{ fontSize: '1.4rem', fontFamily: 'var(--font-heading)', fontWeight: '700', marginBottom: '18px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              환경 설정
            </h2>
            
            <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label className="input-label">Google Gemini API Key</label>
                <input 
                  type="password" 
                  className="input-field" 
                  placeholder="AI 분석을 위한 Gemini API Key 입력"
                  value={settings.geminiApiKey}
                  onChange={(e) => setSettings({ ...settings, geminiApiKey: e.target.value })}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  입력하신 키는 본인 PC의 `backend/config.json`에만 로컬 보관됩니다.
                </span>
              </div>

              <div>
                <label className="input-label">Obsidian Vault 로컬 절대 경로</label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="예: C:\Users\Username\Documents\Obsidian\MyVault"
                  value={settings.obsidianPath}
                  onChange={(e) => setSettings({ ...settings, obsidianPath: e.target.value })}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  회의록 파일을 생성해 저장할 옵시디언 볼트 폴더의 전체 주소입니다.
                </span>
              </div>

              <div>
                <label className="input-label">Obsidian 저장 마크다운 템플릿</label>
                <textarea 
                  className="input-field" 
                  style={{ height: '150px', fontSize: '0.8rem', fontFamily: 'var(--font-sans)', resize: 'vertical' }}
                  placeholder="템플릿 구조 정의 ({{TITLE}}, {{DATE}}, {{SUMMARY}}, {{ACTION_ITEMS}}, {{TRANSCRIPT}} 치환 가능)"
                  value={settings.defaultTemplate}
                  onChange={(e) => setSettings({ ...settings, defaultTemplate: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '10px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsSettingsOpen(false)}>닫기</button>
                <button type="submit" className="btn btn-primary">설정 저장</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
