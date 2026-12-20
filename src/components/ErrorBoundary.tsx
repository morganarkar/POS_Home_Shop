import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let msg = error.message || 'မမျှော်လင့်ထားသော အမှားတစ်ခု ဖြစ်ပေါ်နေပါသည်။';
    try {
      const parsed = JSON.parse(msg);
      if (parsed && typeof parsed.error === 'string') {
        msg = `ဒေတာချိတ်ဆက်မှု အမှား - ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: msg };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
            <h1 className="text-xl font-semibold text-slate-900">အမှားတစ်ခု ဖြစ်ပေါ်နေပါသည်</h1>
            <p className="text-sm text-slate-600 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 transition-colors"
            >
              စာမျက်နှာ ပြန်ဖွင့်မည်
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
